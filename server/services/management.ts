import { invitedMembers, managerOf, parseManagementStyle, type ManagementStyle } from "../../shared/management.js";
import { findHouseholdWithMembers, setManagementStyle, type HouseholdWithMembers } from "../models/households.js";
import type { Membership } from "../models/memberships.js";
import type { NoticeInput } from "../models/notices.js";
import { ServiceError } from "./errors.js";

// SCRUM-105 "Who manages chores", and the rules every role change shares (SCRUM-62): who the
// manager is, who is invited, and the notices a change sends. A change is worked out on a copy
// of the household (what it will look like), compared with how it is, and written with its
// notices in one model call. docs/superpowers/specs/2026-12-02-household-management-design.md

/** What a household looks like to the rules: its style, elected manager and members. */
export type RulesInput = {
  managementStyle: ManagementStyle;
  managerId: string | null;
  memberships: readonly {
    userId: string;
    role: Membership["role"];
    openToNomination: boolean;
    managerVoteForId: string | null;
    user: { name: string };
  }[];
};

export type HouseholdRules = {
  managementStyle: ManagementStyle;
  ownerId: string | null;
  /** The household manager (shared/management.ts managerOf). */
  managerId: string | null;
  /** Who is invited to become manager; none outside "election" households. */
  invitedUserIds: string[];
};

export function householdRules(household: RulesInput): HouseholdRules {
  const ownerId = household.memberships.find((m) => m.role === "owner")?.userId ?? null;
  const managerId = managerOf({ managementStyle: household.managementStyle, ownerId, electedManagerId: household.managerId });
  const invitedUserIds =
    household.managementStyle === "election"
      ? invitedMembers(
          household.memberships.map((m) => ({ userId: m.userId, openToNomination: m.openToNomination, voteFor: m.managerVoteForId })),
          managerId,
        )
      : [];
  return { managementStyle: household.managementStyle, ownerId, managerId, invitedUserIds };
}

/** A member's name in the household, for a notice. */
export function nameIn(household: RulesInput, userId: string): string {
  return household.memberships.find((m) => m.userId === userId)?.user.name ?? "";
}

/** "Your housemates voted for you…" for everyone invited after a change who wasn't before. */
export function invitationNotices(after: RulesInput, before: HouseholdRules): NoticeInput[] {
  return householdRules(after)
    .invitedUserIds.filter((userId) => !before.invitedUserIds.includes(userId))
    .map((userId) => ({ kind: "manager_invited", personName: nameIn(after, userId), recipientId: userId }));
}

/**
 * The notices for a change of manager (SCRUM-62 AC6, SCRUM-105 AC8): everyone but `actorId`
 * hears who the new manager is, and a replaced manager hears they no longer are.
 */
export function managerChangeNotices(before: RulesInput, after: RulesInput, actorId: string): NoticeInput[] {
  const was = householdRules(before).managerId;
  const now = householdRules(after).managerId;
  if (was === now) return [];
  const notices: NoticeInput[] = [];
  if (now !== null) notices.push({ kind: "manager_changed", personName: nameIn(after, now), actorId });
  if (was !== null && was !== actorId) {
    notices.push({ kind: "manager_replaced", personName: nameIn(before, was), recipientId: was });
  }
  return notices;
}

/**
 * Changes who manages chores (SCRUM-105 AC6–AC10; owner only). Votes are kept in every style
 * and count again in "election", which starts without a manager.
 */
export async function saveManagementStyle(membership: Membership, input: unknown): Promise<HouseholdWithMembers> {
  if (membership.role !== "owner") {
    throw new ServiceError("FORBIDDEN", "Only the household owner can change who manages chores.");
  }
  const managementStyle = parseManagementStyle(input);
  if (!managementStyle) throw new ServiceError("VALIDATION_ERROR", "Choose who manages chores.");

  const household = await findHouseholdWithMembers(membership.householdId);
  if (household.managementStyle === managementStyle) return household;
  const after: RulesInput = { ...household, managementStyle, managerId: null };
  const owner = membership.userId;
  const notices: NoticeInput[] = [
    { kind: "style_changed", personName: nameIn(household, owner), actorId: owner },
    ...managerChangeNotices(household, after, owner),
    ...invitationNotices(after, householdRules(household)),
  ];
  await setManagementStyle(membership.householdId, managementStyle, notices);
  return findHouseholdWithMembers(membership.householdId);
}
