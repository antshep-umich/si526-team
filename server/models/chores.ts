import { getPrisma } from "../db.js";
import type { Prisma, RepeatInterval } from "../generated/prisma/client.js";

// The Chore table (TECH_SPEC section 5). Every query here takes a householdId, so
// callers can't read or change another household's chores by accident.

/** The names to load with a chore: its assignee, creator and completer. */
const people = {
  assignee: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  completedBy: { select: { id: true, name: true } },
} as const;

/** A chore with the names of the people on it. */
export type ChoreWithPeople = Prisma.ChoreGetPayload<{ include: typeof people }>;

/**
 * The household's chores that aren't done, plus any done or due on or after `since`
 * (a UTC midnight). The screens narrow this to the person's own week.
 */
export function findChoresForHousehold(householdId: string, since: Date): Promise<ChoreWithPeople[]> {
  return getPrisma().chore.findMany({
    where: {
      householdId,
      OR: [{ completedAt: null }, { completedAt: { gte: since } }, { dueDate: { gte: since } }],
    },
    include: people,
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
  });
}

/**
 * Every chore in the household assigned to this person, done or not, latest due first
 * (personal chore history). The screen filters and re-sorts it.
 */
export function findChoresAssignedTo(householdId: string, assigneeId: string): Promise<ChoreWithPeople[]> {
  return getPrisma().chore.findMany({
    where: { householdId, assigneeId },
    include: people,
    orderBy: [{ dueDate: "desc" }, { createdAt: "desc" }],
  });
}

/** One chore, only if it belongs to this household. */
export function findChoreInHousehold(householdId: string, choreId: string): Promise<ChoreWithPeople | null> {
  return getPrisma().chore.findFirst({ where: { id: choreId, householdId }, include: people });
}

export function createChore(data: {
  householdId: string;
  name: string;
  notes: string | null;
  assigneeId: string;
  /** A UTC midnight; stored as a date without a time. */
  dueDate: Date;
  createdById: string;
  /** SCRUM-61: a CHORE_TYPES id, or null for none. */
  category?: string | null;
  /** SCRUM-104: how often it repeats, or null. */
  repeat?: RepeatInterval | null;
}): Promise<ChoreWithPeople> {
  return getPrisma().chore.create({ data, include: people });
}

/** The chore a repeating chore's completion adds (SCRUM-104 AC3). */
export type NextChore = Parameters<typeof createChore>[0];

/** Changes what the Edit chore form changes (SCRUM-7 AC11). */
export function updateChore(
  choreId: string,
  data: {
    name: string;
    notes: string | null;
    assigneeId: string;
    dueDate: Date;
    category?: string | null;
    repeat?: RepeatInterval | null;
  },
): Promise<ChoreWithPeople> {
  return getPrisma().chore.update({ where: { id: choreId }, data, include: people });
}

/**
 * Marks a chore done (a time and who) or not done (null, null), in one transaction with what
 * goes with it for a repeating chore (SCRUM-104): done adds `next`, linked back to this one,
 * with its "created" history event (AC3); not done removes the chore that added, unless it's
 * been marked done since (AC6).
 */
export function setChoreCompletion(
  choreId: string,
  completion: { completedAt: Date; completedById: string } | { completedAt: null; completedById: null },
  next?: NextChore | null,
): Promise<ChoreWithPeople> {
  return getPrisma().$transaction(async (tx) => {
    const chore = await tx.chore.update({ where: { id: choreId }, data: completion, include: people });
    if (completion.completedAt === null) {
      await tx.chore.deleteMany({ where: { recurredFromId: choreId, completedAt: null } });
    } else if (next) {
      const added = await tx.chore.create({ data: { ...next, recurredFromId: choreId } });
      await tx.choreHistory.create({
        data: { choreId: added.id, eventType: "created", dueDate: next.dueDate, actorId: completion.completedById },
      });
    }
    return chore;
  });
}

/** Deletes one chore, only if it's in this household; its history goes with it. */
export async function deleteChore(householdId: string, choreId: string): Promise<void> {
  await getPrisma().chore.deleteMany({ where: { id: choreId, householdId } });
}


const historyPeople = {
  actor: { select: { id: true, name: true } },
} as const;

export type ChoreHistoryWithActor = Prisma.ChoreHistoryGetPayload<{
  include: typeof historyPeople;
}>;

export async function createChoreHistoryEvent(data: {
  choreId: string;
  eventType: "created" | "completed" | "reopened" | "due_date_changed";
  dueDate?: Date | null;
  actorId?: string | null;
}) {
  return getPrisma().choreHistory.create({
    data,
    include: historyPeople,
  });
}

export async function findChoreHistory(choreId: string) {
  return getPrisma().choreHistory.findMany({
    where: { choreId },
    include: historyPeople,
    orderBy: { createdAt: "desc" },
  });
}