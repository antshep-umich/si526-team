import type { ManagerElectionResponse } from "../../shared/api.js";
import { findHouseholdWithMembers } from "../models/households.js";
import { setManagerVote, setOpenToNomination, type Membership } from "../models/memberships.js";
import { ServiceError } from "./errors.js";

// SCRUM-62 household manager election, first part: who is open to nomination, and each
// member's one vote, which they can change at any time. Votes for someone are cleared when
// they turn nomination off (setOpenToNomination) or leave (removeMembership). Inviting the
// leader and the manager role itself come later.

export type ManagerElection = ManagerElectionResponse;

/** The election as the member sees it: their own setting and vote, and every nominee's votes. */
export async function getManagerElection(membership: Membership): Promise<ManagerElection> {
  const { memberships } = await findHouseholdWithMembers(membership.householdId);
  const me = memberships.find((m) => m.userId === membership.userId);
  if (!me) throw new Error("User is not a member of their own household");
  return {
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

/** Turns "Open to nomination" on or off; off clears the votes for this member (AC2). */
export async function saveOpenToNomination(membership: Membership, input: unknown): Promise<ManagerElection> {
  if (typeof input !== "boolean") throw new ServiceError("VALIDATION_ERROR", "openToNomination must be true or false");
  await setOpenToNomination(membership.userId, input);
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
  if (!(await setManagerVote(membership.userId, membership.householdId, input))) {
    throw new ServiceError("NOMINEE_NOT_AVAILABLE", "That housemate isn't open to nomination");
  }
  return getManagerElection(membership);
}
