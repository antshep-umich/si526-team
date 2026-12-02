import { HOUSEHOLD_NAME_MAX_LENGTH, normalizeInviteCode, parseHouseholdName } from "../../shared/api.js";
import { parseManagementStyle } from "../../shared/management.js";
import { UniqueConflictError } from "../models/errors.js";
import {
  createHouseholdWithOwner,
  findHouseholdByInviteCode,
  findHouseholdWithMembers,
  setInviteCode,
  type HouseholdWithMembers,
} from "../models/households.js";
import { createMembership, findMembershipByUser, removeMembership, type Membership } from "../models/memberships.js";
import type { NoticeInput } from "../models/notices.js";
import { ServiceError } from "./errors.js";
import { newInviteCode } from "./inviteCode.js";
import { householdRules, invitationNotices, nameIn, type RulesInput } from "./management.js";

// Household rules (TECH_SPEC sections 5 and 6): one household per user, the
// creator is its owner, people join with an invite code, only the owner can
// replace the code, and anyone can leave (SCRUM-75).

export type { HouseholdWithMembers, Membership };

const CODE_ATTEMPTS = 5;

function alreadyInHousehold(): ServiceError {
  return new ServiceError("ALREADY_IN_HOUSEHOLD", "You already belong to a household");
}

/** The user's membership, or null if they haven't joined a household. */
export function findMembership(userId: string): Promise<Membership | null> {
  return findMembershipByUser(userId);
}

/** A household with its members, oldest first, and each member's name. */
export function getHousehold(householdId: string): Promise<HouseholdWithMembers> {
  return findHouseholdWithMembers(householdId);
}

/** Creates a household with `userId` as its owner, managed as `managementStyle` says (SCRUM-105). */
export async function createHousehold(userId: string, name: string, managementStyle: unknown): Promise<HouseholdWithMembers> {
  const cleanName = parseHouseholdName(name);
  if (!cleanName) {
    throw new ServiceError(
      "VALIDATION_ERROR",
      `Household name must be 1 to ${HOUSEHOLD_NAME_MAX_LENGTH} characters`,
    );
  }
  const style = parseManagementStyle(managementStyle);
  if (!style) throw new ServiceError("VALIDATION_ERROR", "Choose who manages chores.");
  if (await findMembership(userId)) throw alreadyInHousehold();

  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    try {
      const household = await createHouseholdWithOwner({
        name: cleanName,
        inviteCode: newInviteCode(),
        ownerId: userId,
        managementStyle: style,
      });
      return await getHousehold(household.id);
    } catch (err) {
      if (!(err instanceof UniqueConflictError)) throw err;
      // Either this user joined or created a household a moment ago (two tabs),
      // or the random invite code is already taken. Only the second is worth a retry.
      if (await findMembership(userId)) throw alreadyInHousehold();
    }
  }
  throw new Error("Could not generate an unused invite code");
}

/**
 * Adds `userId` to the household with this invite code. Joining the household
 * you're already in succeeds with `joined: false`, so a double tap is harmless.
 */
export async function joinHousehold(
  userId: string,
  inviteCode: string,
): Promise<{ household: HouseholdWithMembers; joined: boolean }> {
  const code = normalizeInviteCode(inviteCode);
  if (!code) throw new ServiceError("VALIDATION_ERROR", "Enter an invite code");

  const household = await findHouseholdByInviteCode(code);
  if (!household) throw new ServiceError("INVITE_CODE_NOT_FOUND", "No household has that invite code");

  let membership = await findMembership(userId);
  let joined = false;
  if (!membership) {
    try {
      membership = await createMembership({ userId, householdId: household.id, role: "member" });
      joined = true;
    } catch (err) {
      if (!(err instanceof UniqueConflictError)) throw err;
      // The same user joined somewhere a moment ago (double tap, two tabs).
      membership = await findMembership(userId);
      if (!membership) throw err;
    }
  }
  if (membership.householdId !== household.id) throw alreadyInHousehold();
  return { household: await getHousehold(household.id), joined };
}

/** Replaces the invite code (owner only). The old code stops working immediately. */
export async function regenerateInviteCode(membership: Membership): Promise<HouseholdWithMembers> {
  if (membership.role !== "owner") {
    throw new ServiceError("FORBIDDEN", "Only the household owner can change the invite code");
  }

  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    try {
      await setInviteCode(membership.householdId, newInviteCode());
      return await getHousehold(membership.householdId);
    } catch (err) {
      if (!(err instanceof UniqueConflictError)) throw err;
    }
  }
  throw new Error("Could not generate an unused invite code");
}

/**
 * Leaves the household (SCRUM-75). The member's open chores there become unassigned, done
 * ones keep their name, and housemates are told. The last member's leaving deletes the
 * household and its chores. An owner who leaves is replaced by the longest-standing member,
 * who in "Owner manages" also becomes manager (SCRUM-105 AC12, Anthony, 2026-12-02). An
 * elected manager who leaves leaves none, and the next nominee is invited (SCRUM-62 AC14).
 * They can rejoin with an invite code, as a new member.
 */
export async function leaveHousehold(membership: Membership): Promise<{ householdDeleted: boolean }> {
  const me = membership.userId;
  const household = await findHouseholdWithMembers(membership.householdId);
  const others = household.memberships.filter((m) => m.userId !== me);
  const newOwnerId = membership.role === "owner" ? (others[0]?.userId ?? null) : null;
  const clearManager = household.managementStyle === "election" && household.managerId === me;
  const after: RulesInput = {
    ...household,
    managerId: clearManager ? null : household.managerId,
    memberships: others.map((m) => ({
      ...m,
      role: m.userId === newOwnerId ? "owner" : m.role,
      managerVoteForId: m.managerVoteForId === me ? null : m.managerVoteForId,
    })),
  };
  const notices: NoticeInput[] = [];
  if (newOwnerId) {
    const kind = household.managementStyle === "owner" ? "owner_and_manager_changed" : "owner_changed";
    notices.push({ kind, personName: nameIn(household, newOwnerId) });
  }
  notices.push(...invitationNotices(after, householdRules(household)));
  return removeMembership(me, { newOwnerId, clearManager, notices });
}
