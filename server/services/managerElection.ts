import type { ManagerElectionResponse } from "../../shared/api.js";
import { findHouseholdWithMembers, setElectedManager, stepDownManager } from "../models/households.js";
import { setManagerVote, setOpenToNomination, type Membership } from "../models/memberships.js";
import { ServiceError } from "./errors.js";
import { householdRules, invitationNotices, managerChangeNotices, type RulesInput } from "./management.js";

// SCRUM-62 household manager election: who is open to nomination, each member's one vote
// (changeable at any time), who is invited to become manager, and becoming or stepping down
// as manager. Votes for someone are cleared when they turn nomination off or leave. Only
// "election" households elect (SCRUM-105); elsewhere votes are kept but don't count.

export type ManagerElection = ManagerElectionResponse;

/** The election as the member sees it: their own setting and vote, every nominee's votes, the manager and who is invited. */
export async function getManagerElection(membership: Membership): Promise<ManagerElection> {
  const household = await findHouseholdWithMembers(membership.householdId);
  const { memberships } = household;
  const me = memberships.find((m) => m.userId === membership.userId);
  if (!me) throw new Error("User is not a member of their own household");
  const rules = householdRules(household);
  return {
    managementStyle: rules.managementStyle,
    managerId: rules.managerId,
    invitedUserIds: rules.invitedUserIds,
    openToNomination: me.openToNomination,
    myVote: me.managerVoteForId,
    nominees: memberships
      .filter((m) => m.openToNomination)
      .map((m) => ({
        userId: m.userId,
        name: m.user.name,
        votes: memberships.filter((voter) => voter.managerVoteForId === m.userId).length,
      })),
  };
}

/** The household with one member's row changed, for working out a change before it's written. */
function withMember(
  household: RulesInput,
  userId: string,
  change: Partial<RulesInput["memberships"][number]>,
): RulesInput {
  return { ...household, memberships: household.memberships.map((m) => (m.userId === userId ? { ...m, ...change } : m)) };
}

/** Turns "Open to nomination" on or off; off clears the votes for this member (AC2). */
export async function saveOpenToNomination(membership: Membership, input: unknown): Promise<ManagerElection> {
  if (typeof input !== "boolean") throw new ServiceError("VALIDATION_ERROR", "openToNomination must be true or false");
  const household = await findHouseholdWithMembers(membership.householdId);
  let after = withMember(household, membership.userId, { openToNomination: input });
  if (!input) {
    after = {
      ...after,
      memberships: after.memberships.map((m) => (m.managerVoteForId === membership.userId ? { ...m, managerVoteForId: null } : m)),
    };
  }
  await setOpenToNomination(membership.userId, input, invitationNotices(after, householdRules(household)));
  return getManagerElection(membership);
}

/** Saves the member's vote, replacing any earlier one; null takes it back (AC1). */
export async function saveManagerVote(membership: Membership, input: unknown): Promise<ManagerElection> {
  if (input !== null && (typeof input !== "string" || input === "")) {
    throw new ServiceError("VALIDATION_ERROR", "Choose a housemate to nominate");
  }
  if (input === membership.userId) {
    throw new ServiceError("NOMINEE_NOT_AVAILABLE", "You can't nominate yourself");
  }
  const household = await findHouseholdWithMembers(membership.householdId);
  const after = withMember(household, membership.userId, { managerVoteForId: input });
  const notices = invitationNotices(after, householdRules(household));
  if (!(await setManagerVote(membership.userId, membership.householdId, input, notices))) {
    throw new ServiceError("NOMINEE_NOT_AVAILABLE", "That housemate isn't open to nomination");
  }
  return getManagerElection(membership);
}

/**
 * "Become household manager" (AC6, AC9): anyone may while an election household has no
 * manager; with a manager, only someone invited (they have more votes, AC4). If two accept at
 * once, the second finds the manager changed and gets MANAGER_ROLE_UNAVAILABLE (AC8).
 */
export async function becomeManager(membership: Membership): Promise<ManagerElection> {
  const household = await findHouseholdWithMembers(membership.householdId);
  const rules = householdRules(household);
  const me = membership.userId;
  if (rules.managementStyle !== "election") {
    throw new ServiceError("MANAGER_ROLE_UNAVAILABLE", "This household doesn't elect its manager.");
  }
  if (rules.managerId === me) return getManagerElection(membership);
  if (rules.managerId !== null && !rules.invitedUserIds.includes(me)) {
    throw new ServiceError("MANAGER_ROLE_UNAVAILABLE", "You aren't invited to become household manager.");
  }
  const after: RulesInput = { ...household, managerId: me };
  const notices = [...managerChangeNotices(household, after, me), ...invitationNotices(after, rules)];
  if (!(await setElectedManager(membership.householdId, rules.managerId, me, notices))) {
    throw new ServiceError("MANAGER_ROLE_UNAVAILABLE", "Someone else became household manager first.");
  }
  return getManagerElection(membership);
}

/**
 * "Step down" (AC12): the household has no manager, and the top remaining nominee is invited.
 * Stepping down also turns your nomination off (and so clears the votes for you), or you'd be
 * invited straight back.
 */
export async function stepDown(membership: Membership): Promise<ManagerElection> {
  const household = await findHouseholdWithMembers(membership.householdId);
  const rules = householdRules(household);
  const me = membership.userId;
  if (rules.managementStyle !== "election" || rules.managerId !== me) {
    throw new ServiceError("FORBIDDEN", "Only the household manager can step down.");
  }
  const after: RulesInput = {
    ...household,
    managerId: null,
    memberships: household.memberships.map((m) => ({
      ...m,
      openToNomination: m.userId === me ? false : m.openToNomination,
      managerVoteForId: m.managerVoteForId === me ? null : m.managerVoteForId,
    })),
  };
  if (!(await stepDownManager(membership.householdId, me, invitationNotices(after, rules)))) {
    throw new ServiceError("MANAGER_ROLE_UNAVAILABLE", "You're no longer the household manager.");
  }
  return getManagerElection(membership);
}
