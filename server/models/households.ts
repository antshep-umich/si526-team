import { getPrisma } from "../db.js";
import type { Household } from "../generated/prisma/client.js";
import { translateUniqueConflict } from "./errors.js";
import { writeNotices, type NoticeInput } from "./notices.js";

// The Household table. inviteCode is unique.

export type { Household };
export type AssignmentMethod = NonNullable<Household["assignmentMethod"]>;
export type ManagementStyle = Household["managementStyle"];

/** A household with its members, oldest first, and each member's name. */
export type HouseholdWithMembers = Awaited<ReturnType<typeof findHouseholdWithMembers>>;

export function findHouseholdWithMembers(householdId: string) {
  return getPrisma().household.findUniqueOrThrow({
    where: { id: householdId },
    include: {
      memberships: {
        orderBy: { joinedAt: "asc" },
        include: { user: { select: { name: true } } },
      },
    },
  });
}

export function findHouseholdByInviteCode(inviteCode: string): Promise<Household | null> {
  return getPrisma().household.findUnique({ where: { inviteCode } });
}

/**
 * Creates a household and its owner's membership in one write, so a household
 * can never exist without its owner. Throws UniqueConflictError if the invite
 * code is taken or the owner already has a membership.
 */
export function createHouseholdWithOwner(data: {
  name: string;
  inviteCode: string;
  ownerId: string;
  managementStyle: ManagementStyle;
}): Promise<Household> {
  return translateUniqueConflict(() =>
    getPrisma().household.create({
      data: {
        name: data.name,
        inviteCode: data.inviteCode,
        managementStyle: data.managementStyle,
        memberships: { create: { userId: data.ownerId, role: "owner" } },
      },
    }),
  );
}

/** Replaces the invite code. Throws UniqueConflictError if the new code is taken. */
export function setInviteCode(householdId: string, inviteCode: string): Promise<Household> {
  return translateUniqueConflict(() =>
    getPrisma().household.update({ where: { id: householdId }, data: { inviteCode } }),
  );
}

/** Saves how the household's chores get assigned (SCRUM-72; the manager's, SCRUM-105). */
export function setAssignmentMethod(householdId: string, assignmentMethod: AssignmentMethod): Promise<Household> {
  return getPrisma().household.update({ where: { id: householdId }, data: { assignmentMethod } });
}

/**
 * Changes who manages chores (SCRUM-105) and writes its notices, in one transaction. Any elected
 * manager goes: "election" always starts without one, and the other styles don't use it.
 */
export function setManagementStyle(householdId: string, managementStyle: ManagementStyle, notices: NoticeInput[]): Promise<Household> {
  return getPrisma().$transaction(async (tx) => {
    const household = await tx.household.update({ where: { id: householdId }, data: { managementStyle, managerId: null } });
    await writeNotices(tx, householdId, notices);
    return household;
  });
}

/**
 * Sets the elected manager (SCRUM-62; null: nobody) only if the household is an election and its
 * manager is still `expectedManagerId`, then writes the notices, in one transaction. False,
 * writing nothing, when it isn't: someone else became manager first, or the style changed.
 */
export function setElectedManager(
  householdId: string,
  expectedManagerId: string | null,
  managerId: string | null,
  notices: NoticeInput[],
): Promise<boolean> {
  return getPrisma().$transaction(async (tx) => {
    const { count } = await tx.household.updateMany({
      where: { id: householdId, managementStyle: "election", managerId: expectedManagerId },
      data: { managerId },
    });
    if (count === 0) return false;
    await writeNotices(tx, householdId, notices);
    return true;
  });
}

/**
 * "Step down" (SCRUM-62 AC12): the elected manager stops being manager and, like turning
 * nomination off, leaves the running, so the votes for them go; then the notices. One
 * transaction. False, writing nothing, if they aren't the manager any more.
 */
export function stepDownManager(householdId: string, managerId: string, notices: NoticeInput[]): Promise<boolean> {
  return getPrisma().$transaction(async (tx) => {
    const { count } = await tx.household.updateMany({
      where: { id: householdId, managementStyle: "election", managerId },
      data: { managerId: null },
    });
    if (count === 0) return false;
    await tx.membership.update({ where: { userId: managerId }, data: { openToNomination: false } });
    await tx.membership.updateMany({ where: { householdId, managerVoteForId: managerId }, data: { managerVoteForId: null } });
    await writeNotices(tx, householdId, notices);
    return true;
  });
}

/**
 * Reads the Household table, so it throws if the database is unreachable, isn't
 * configured, or migrations haven't run. Used by the health check.
 */
export async function checkHouseholdTable(): Promise<void> {
  await getPrisma().household.findFirst({ select: { id: true } });
}
