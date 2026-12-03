import {
  canEditChore,
  isIsoDate,
  parseChoreName,
  parseChoreNotes,
  CHORE_NAME_MAX_LENGTH,
  CHORE_NOTES_MAX_LENGTH,
} from "../../shared/chores.js";
import { parseChoreType } from "../../shared/preferences.js";
import { nextDueDate, parseRepeat } from "../../shared/repeat.js";
import {
  createChore as insertChore,
  createChoreHistoryEvent,
  deleteChore as removeChore,
  findChoreHistory,
  findChoreInHousehold,
  findChoresAssignedTo,
  findChoresForHousehold,
  setChoreCompletion,
  updateChore,
  type ChoreWithPeople,
} from "../models/chores.js";
import { findHouseholdWithMembers } from "../models/households.js";
import { findMembershipByUser, type Membership } from "../models/memberships.js";
import { createNotices, type NoticeInput } from "../models/notices.js";
import { ServiceError } from "./errors.js";
import { householdRules } from "./management.js";

// Chore rules (Jira SCRUM-6 Add a Chore, SCRUM-7 View the Chore List, SCRUM-8 Mark a
// Chore Done). Every function takes the caller's membership, so a chore is only
// ever found inside the caller's own household.

export type { ChoreWithPeople };

const DAY_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "YYYY-MM-DD" → that date's UTC midnight, the form Prisma uses for date-only columns. */
function utcDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`);
}

/** Today's UTC date, minus `days`. */
function utcDaysAgo(days: number, now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - days * DAY_MS);
}

function choreNotFound(): ServiceError {
  return new ServiceError("CHORE_NOT_FOUND", "That chore isn't in your household.");
}

async function findOwnChore(membership: Membership, choreId: string): Promise<ChoreWithPeople> {
  if (!UUID.test(choreId)) throw choreNotFound();
  const chore = await findChoreInHousehold(membership.householdId, choreId);
  if (!chore) throw choreNotFound();
  return chore;
}

/**
 * The household's chores that aren't done, plus those done or due since `since`
 * ("YYYY-MM-DD", the start of the person's week; default: 7 days ago). One extra day
 * is included because the person's date can be a day behind UTC.
 */
export function listChores(membership: Membership, since?: string): Promise<ChoreWithPeople[]> {
  if (since !== undefined && !isIsoDate(since)) {
    throw new ServiceError("VALIDATION_ERROR", "since must be a date written YYYY-MM-DD");
  }
  const from = since ? new Date(utcDate(since).getTime() - DAY_MS) : utcDaysAgo(8);
  return findChoresForHousehold(membership.householdId, from);
}

/**
 * The caller's chore history: every chore in their household assigned to them,
 * done or not, latest due first.
 */
export function listMyChoreHistory(membership: Membership): Promise<ChoreWithPeople[]> {
  return findChoresAssignedTo(membership.householdId, membership.userId);
}

export function getChore(membership: Membership, choreId: string): Promise<ChoreWithPeople> {
  return findOwnChore(membership, choreId);
}

/** Gets the history of one chore within the caller's household (SCRUM-45). */
export async function getChoreHistory(membership: Membership, choreId: string) {
  const chore = await findOwnChore(membership, choreId);
  const history = await findChoreHistory(chore.id);

  return {
    chore,
    history,
  };
}

/** `category` (SCRUM-61) and `repeat` (SCRUM-104) are optional: missing, null or "" means none. */
type ChoreInput = {
  name: string;
  assigneeId: string;
  dueDate: string;
  notes: unknown;
  category?: unknown;
  repeat?: unknown;
};

/**
 * Checks the Add chore / Edit chore form. The due date can't be in the past: the screen
 * checks the person's own "today"; here anything from yesterday (UTC) on is accepted,
 * because a phone west of UTC can still be on yesterday's date. `keptDueDate` is an
 * edited chore's current due date, which may stay as it is even if it has passed.
 */
async function checkChoreInput(membership: Membership, input: ChoreInput, keptDueDate?: Date) {
  const name = parseChoreName(input.name);
  if (!name) {
    throw new ServiceError(
      "VALIDATION_ERROR",
      input.name.trim()
        ? `Chore name must be ${CHORE_NAME_MAX_LENGTH} characters or fewer.`
        : "Chore name is required.",
    );
  }
  if (!input.assigneeId) {
    throw new ServiceError("VALIDATION_ERROR", "Choose who this chore is assigned to.");
  }
  if (!isIsoDate(input.dueDate)) throw new ServiceError("VALIDATION_ERROR", "Choose a due date.");
  const dueDate = utcDate(input.dueDate);
  const unchanged = keptDueDate !== undefined && keptDueDate.getTime() === dueDate.getTime();
  if (!unchanged && dueDate < utcDaysAgo(1)) throw new ServiceError("DUE_DATE_IN_PAST", "Due date can't be in the past.");
  const notes = parseChoreNotes(input.notes);
  if (notes === undefined) {
    throw new ServiceError("VALIDATION_ERROR", `Notes must be ${CHORE_NOTES_MAX_LENGTH} characters or fewer.`);
  }

  // SCRUM-61: optional.
  const noCategory = input.category === undefined || input.category === null || input.category === "";
  const category = noCategory ? null : parseChoreType(input.category);
  if (!noCategory && !category) throw new ServiceError("VALIDATION_ERROR", "Choose a category from the list.");

  // SCRUM-104: optional; "none" is the form's "Does not repeat".
  const repeat = parseRepeat(input.repeat);
  if (repeat === undefined) throw new ServiceError("VALIDATION_ERROR", "Choose how often this chore repeats from the list.");

  const assignee = await findMembershipByUser(input.assigneeId);
  if (assignee?.householdId !== membership.householdId) {
    throw new ServiceError("ASSIGNEE_NOT_IN_HOUSEHOLD", "That person isn't in your household.");
  }
  return { name, notes, assigneeId: input.assigneeId, dueDate, category, repeat };
}

/** Adds a chore (SCRUM-6). Any member can add one and assign it to any member, including themself. */
export async function addChore(membership: Membership, input: ChoreInput): Promise<ChoreWithPeople> {
  const fields = await checkChoreInput(membership, input);
  const { dueDate } = fields;

  const chore = await insertChore({
    householdId: membership.householdId,
    ...fields,
    createdById: membership.userId,
  });

  await createChoreHistoryEvent({
    choreId: chore.id,
    eventType: "created",
    dueDate,
    actorId: membership.userId,
  });

  return chore;
}

/**
 * Edits a chore (SCRUM-7 AC11, the pencil in its details). Only the household manager may, or
 * anyone in a household with no manager (canEditChore; SCRUM-62 AC10–AC11, SCRUM-105). A new
 * due date is recorded in its history; a new assignee and the previous one are told (AC10).
 */
export async function editChore(membership: Membership, choreId: string, input: ChoreInput): Promise<ChoreWithPeople> {
  const chore = await findOwnChore(membership, choreId);
  const { managementStyle, managerId } = householdRules(await findHouseholdWithMembers(membership.householdId));
  if (!canEditChore({ managementStyle, managerId }, membership.userId)) {
    throw new ServiceError("NOT_ALLOWED_TO_EDIT", "Only the household manager can edit chores.");
  }
  const fields = await checkChoreInput(membership, input, chore.dueDate);
  const updated = await updateChore(chore.id, fields);
  await createNotices(membership.householdId, reassignmentNotices(chore, updated, membership.userId));

  if (fields.dueDate.getTime() !== chore.dueDate.getTime()) {
    await createChoreHistoryEvent({
      choreId: chore.id,
      eventType: "due_date_changed",
      dueDate: fields.dueDate,
      actorId: membership.userId,
    });
  }
  return updated;
}

/** "[Chore] was reassigned to you." and "…to [Name]." for the new and previous assignee, not the editor. */
function reassignmentNotices(before: ChoreWithPeople, after: ChoreWithPeople, editorId: string): NoticeInput[] {
  if (before.assigneeId === after.assigneeId || !after.assignee) return [];
  const about = { personName: after.assignee.name, choreName: after.name, actorId: editorId };
  const notices: NoticeInput[] = [];
  if (after.assignee.id !== editorId) notices.push({ kind: "chore_reassigned_to_you", recipientId: after.assignee.id, ...about });
  if (before.assigneeId && before.assigneeId !== editorId) {
    notices.push({ kind: "chore_reassigned_away", recipientId: before.assigneeId, ...about });
  }
  return notices;
}

/** Only the assignee can mark a chore done or undo it (SCRUM-8). */
function assertAssignee(membership: Membership, chore: ChoreWithPeople) {
  if (chore.assigneeId !== membership.userId) {
    throw new ServiceError("NOT_ASSIGNEE", "Only the person this chore is assigned to can mark it done.");
  }
}

/**
 * Marks a chore done now. Doing it twice is harmless: the first time stands. A repeating chore
 * adds the next one, the same but due one interval later (SCRUM-104 AC3, AC7).
 */
export async function completeChore(membership: Membership, choreId: string): Promise<ChoreWithPeople> {
  const chore = await findOwnChore(membership, choreId);
  assertAssignee(membership, chore);
  if (chore.completedAt) return chore;

  const completedAt = new Date();
  const next =
    chore.repeat && chore.assigneeId
      ? {
          householdId: chore.householdId,
          name: chore.name,
          notes: chore.notes,
          category: chore.category,
          assigneeId: chore.assigneeId,
          dueDate: utcDate(nextDueDate(chore.dueDate.toISOString().slice(0, 10), chore.repeat)),
          createdById: membership.userId,
          repeat: chore.repeat,
        }
      : null;

  const updatedChore = await setChoreCompletion(chore.id, { completedAt, completedById: membership.userId }, next);

  await createChoreHistoryEvent({
    choreId: chore.id,
    eventType: "completed",
    dueDate: chore.dueDate,
    actorId: membership.userId,
  });

  return updatedChore;
}

/**
 * Undoes "done": the chore goes back to To do, or Overdue if its due date has passed. For a
 * repeating chore, the one marking it done added goes too, unless it's done (SCRUM-104 AC6).
 */
export async function undoChore(membership: Membership, choreId: string): Promise<ChoreWithPeople> {
  const chore = await findOwnChore(membership, choreId);
  assertAssignee(membership, chore);
  if (!chore.completedAt) return chore;

  const updatedChore = await setChoreCompletion(chore.id, {
    completedAt: null,
    completedById: null,
  });

  await createChoreHistoryEvent({
    choreId: chore.id,
    eventType: "reopened",
    dueDate: chore.dueDate,
    actorId: membership.userId,
  });

  return updatedChore;
}

/**
 * Deletes a chore, from Edit chore: those who may edit it may delete it (the household manager,
 * or anyone with no manager; Anthony, 2026-12-02). Its history goes with it; a chore that
 * repeats adds nothing, and the past ones it came from stay (SCRUM-104 AC5).
 */
export async function deleteChore(membership: Membership, choreId: string): Promise<void> {
  const chore = await findOwnChore(membership, choreId);
  const { managementStyle, managerId } = householdRules(await findHouseholdWithMembers(membership.householdId));
  if (!canEditChore({ managementStyle, managerId }, membership.userId)) {
    throw new ServiceError("NOT_ALLOWED_TO_EDIT", "Only the household manager can delete chores.");
  }
  await removeChore(membership.householdId, chore.id);
}
