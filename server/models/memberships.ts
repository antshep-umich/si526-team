import { getPrisma } from "../db.js";
import type { Membership } from "../generated/prisma/client.js";
import { translateUniqueConflict } from "./errors.js";
import { writeNotices, type NoticeInput } from "./notices.js";

// The Membership table: who belongs to which household, and as what.
// userId is unique, so a user has at most one membership (TECH_SPEC section 5).

export type { Membership };
export type MembershipRole = Membership["role"];
export type WeeklyWorkload = NonNullable<Membership["weeklyWorkload"]>;

/** The user's membership, or null if they haven't joined a household. */
export function findMembershipByUser(userId: string): Promise<Membership | null> {
  return getPrisma().membership.findUnique({ where: { userId } });
}

/** Adds a membership. Throws UniqueConflictError if the user already has one. */
export function createMembership(data: {
  userId: string;
  householdId: string;
  role: MembershipRole;
}): Promise<Membership> {
  return translateUniqueConflict(() => getPrisma().membership.create({ data }));
}

/** Saves the member's chore preferences (SCRUM-72). */
export function setChorePreferences(
  userId: string,
  data: { choreTypes: string[]; weeklyWorkload: WeeklyWorkload | null },
): Promise<Membership> {
  return getPrisma().membership.update({ where: { userId }, data });
}

/** What else changes when someone leaves (SCRUM-105 AC12, SCRUM-62 AC14), worked out by the service. */
export type AfterLeaving = {
  /** Who becomes owner, when the owner leaves. */
  newOwnerId: string | null;
  /** The leaver was the elected manager. */
  clearManager: boolean;
  /** Besides "[Name] left the household.": the new owner, invitations. */
  notices: NoticeInput[];
};

/**
 * Takes the user out of their household in one write (SCRUM-75): their open chores there
 * become unassigned, their membership goes, and housemates get a "left" notice. Done chores
 * keep their name. If nobody is left, the household is deleted with all of its chores.
 * Roles are handed on as `after` says, in the same write.
 */
export async function removeMembership(userId: string, after: AfterLeaving): Promise<{ householdDeleted: boolean }> {
  return getPrisma().$transaction(async (tx) => {
    const gone = await tx.membership.delete({ where: { userId }, include: { user: { select: { name: true } } } });
    const householdId = gone.householdId;
    // Counted after the delete, so two last members leaving at once can't leave an empty household.
    if ((await tx.membership.count({ where: { householdId } })) === 0) {
      await tx.household.delete({ where: { id: householdId } });
      return { householdDeleted: true };
    }
    await tx.chore.updateMany({ where: { householdId, assigneeId: userId, completedAt: null }, data: { assigneeId: null } });
    // SCRUM-62: votes for them go too. Their own vote went with their membership.
    await tx.membership.updateMany({ where: { householdId, managerVoteForId: userId }, data: { managerVoteForId: null } });
    if (after.newOwnerId) await tx.membership.update({ where: { userId: after.newOwnerId }, data: { role: "owner" } });
    if (after.clearManager) {
      await tx.household.updateMany({ where: { id: householdId, managerId: userId }, data: { managerId: null } });
    }
    await tx.householdNotice.create({ data: { householdId, kind: "member_left", personName: gone.user.name } });
    await writeNotices(tx, householdId, after.notices);
    return { householdDeleted: false };
  });
}

/** Marks household notices up to `seenAt` as shown to this member (SCRUM-75). */
export function setNoticesSeen(userId: string, seenAt: Date): Promise<Membership> {
  return getPrisma().membership.update({ where: { userId }, data: { noticesSeenAt: seenAt } });
}

/**
 * Turns "Open to nomination" on or off (SCRUM-62). Turning it off clears every vote for the
 * member in the same write, so a vote can't outlive the nomination. Writes `notices` (new
 * invitations) with it.
 */
export async function setOpenToNomination(userId: string, open: boolean, notices: NoticeInput[]): Promise<Membership> {
  return getPrisma().$transaction(async (tx) => {
    const membership = await tx.membership.update({ where: { userId }, data: { openToNomination: open } });
    if (!open) {
      await tx.membership.updateMany({
        where: { householdId: membership.householdId, managerVoteForId: userId },
        data: { managerVoteForId: null },
      });
    }
    await writeNotices(tx, membership.householdId, notices);
    return membership;
  });
}

/**
 * Saves the member's one vote for household manager (SCRUM-62), replacing any earlier one;
 * null takes it back. Returns false, saving nothing, unless the nominee is in the voter's
 * household and open to nomination. The check, the write and `notices` (new invitations) share
 * a transaction.
 */
export async function setManagerVote(
  userId: string,
  householdId: string,
  nomineeId: string | null,
  notices: NoticeInput[],
): Promise<boolean> {
  return getPrisma().$transaction(async (tx) => {
    if (nomineeId !== null) {
      const nominee = await tx.membership.findFirst({
        where: { userId: nomineeId, householdId, openToNomination: true },
        select: { userId: true },
      });
      if (!nominee) return false;
    }
    await tx.membership.update({ where: { userId }, data: { managerVoteForId: nomineeId } });
    await writeNotices(tx, householdId, notices);
    return true;
  });
}
