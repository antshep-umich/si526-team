// Types shared by the React app and the API. Zod schemas join these once the team confirms Zod.

import type { AssignmentMethod, ChoreType } from "./preferences.js";
import type { ManagementStyle } from "./management.js";

/** Shape of every API error response (TECH_SPEC section 6). */
export interface ApiError {
  error: { code: string; message: string };
}

/** Body of a successful GET /api/health. */
export interface HealthResponse {
  status: "ok";
  database: "ok";
}

/** Builds an error body in the shared format. */
export function apiError(code: string, message: string): ApiError {
  return { error: { code, message } };
}

export type MembershipRole = "owner" | "member";

export interface HouseholdMember {
  userId: string;
  /** The name they signed up with. Housemates see names only, never emails. */
  name: string;
  role: MembershipRole;
  /** ISO 8601 timestamp. */
  joinedAt: string;
  /** SCRUM-61: the chore types they'd like (Set chore preferences), shown when assigning. */
  choreTypes: ChoreType[];
}

/** Body of every successful /api/households response. */
export interface HouseholdResponse {
  id: string;
  name: string;
  inviteCode: string;
  /** ISO 8601 timestamp. */
  createdAt: string;
  /** The current user's role in this household. */
  role: MembershipRole;
  /** Oldest member first. */
  members: HouseholdMember[];
  /** SCRUM-72 "Set household manager preferences"; null until the manager picks one. */
  assignmentMethod: AssignmentMethod | null;
  /** SCRUM-105 "Who manages chores". */
  managementStyle: ManagementStyle;
  /** The household manager's userId, or null (shared/management.ts managerOf). */
  managerId: string | null;
  /** Who is invited to become household manager now (SCRUM-62); empty outside "election". */
  invitedUserIds: string[];
}

/** Body of POST /api/households. */
export interface CreateHouseholdRequest {
  name: string;
  managementStyle: ManagementStyle;
}

/** Body of PUT /api/households/current/management-style (owner only). */
export interface ManagementStyleRequest {
  managementStyle: ManagementStyle;
}

/** What a notice is about (SCRUM-75, SCRUM-62, SCRUM-105); src/useHouseholdNotices.ts has the words. */
export type HouseholdNoticeKind =
  | "member_left"
  | "manager_changed"
  | "manager_replaced"
  | "manager_invited"
  | "chore_reassigned_to_you"
  | "chore_reassigned_away"
  | "style_changed"
  | "owner_changed"
  | "owner_and_manager_changed";

/** SCRUM-75 AC8: news for the household (or for you), shown once to each member. */
export interface HouseholdNotice {
  id: string;
  kind: HouseholdNoticeKind;
  /** Who it's about, by name at the time. */
  personName: string;
  /** The chore it's about, by name at the time (chore_reassigned_*), or null. */
  choreName: string | null;
  /** ISO 8601 timestamp. */
  createdAt: string;
}

/** Body of GET /api/households/current/notices: the ones not seen yet, oldest first. */
export interface HouseholdNoticesResponse {
  notices: HouseholdNotice[];
}

/** Body of PUT /api/households/current/notices/seen. */
export interface NoticesSeenRequest {
  /** The newest notice shown (its createdAt). */
  through: string;
}

/** SCRUM-62: a housemate who is open to nomination for household manager. */
export interface ManagerNominee {
  userId: string;
  name: string;
  /** How many members of the household vote for them now. */
  votes: number;
}

/** Body of every /api/households/current/manager-election response, as seen by the signed-in member. */
export interface ManagerElectionResponse {
  /** SCRUM-105: the election only applies to "election" households. */
  managementStyle: ManagementStyle;
  /** The household manager's userId, or null (shared/management.ts managerOf). */
  managerId: string | null;
  /** Who is invited to become household manager now (SCRUM-62 AC3, AC4, AC8). */
  invitedUserIds: string[];
  /** Whether housemates can vote for you ("Open to nomination" on your profile). */
  openToNomination: boolean;
  /** Who you vote for (their userId), or null. */
  myVote: string | null;
  /** Everyone open to nomination, you included if you are, oldest member first. */
  nominees: ManagerNominee[];
}

/** Body of PUT /api/households/current/manager-election/open-to-nomination. */
export interface OpenToNominationRequest {
  openToNomination: boolean;
}

/** Body of PUT /api/households/current/manager-election/vote. null takes your vote back. */
export interface ManagerVoteRequest {
  nomineeId: string | null;
}

export const HOUSEHOLD_NAME_MAX_LENGTH = 60;

/** Returns the trimmed name, or null if it isn't 1 to 60 characters of text. */
export function parseHouseholdName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length >= 1 && name.length <= HOUSEHOLD_NAME_MAX_LENGTH ? name : null;
}

/**
 * Cleans up a typed invite code: ignores spaces, hyphens and letter case, so
 * "abcd-efgh" matches "ABCDEFGH". Returns null if nothing usable is left.
 */
export function normalizeInviteCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  return code.length >= 1 && code.length <= 32 ? code : null;
}
