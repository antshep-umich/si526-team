// In-memory stand-ins for the household, membership and chore models, for tests that
// shouldn't need a database. Each function is typed as the real model function,
// so the fake can't drift from the real API. It enforces the same unique rules
// as the database (invite code; one membership per user) and fails the same way
// the models do (UniqueConflictError). Use it in place of the models:
//
//   vi.mock("../models/households.js", () => import("../test/fakeModels.js"));
//   vi.mock("../models/memberships.js", () => import("../test/fakeModels.js"));
//   vi.mock("../models/chores.js", () => import("../test/fakeModels.js"));
//   vi.mock("../models/notices.js", () => import("../test/fakeModels.js"));
//   import { db } from "../test/fakeModels.js";   // to set up and inspect rows
//   beforeEach(() => db.reset());
//
// The real models' Prisma queries are covered by models/*.test.ts and the e2e tests.
import { UniqueConflictError } from "../models/errors.js";
import type * as householdsModel from "../models/households.js";
import type { Household } from "../models/households.js";
import type * as membershipsModel from "../models/memberships.js";
import type { Membership, MembershipRole } from "../models/memberships.js";
import type * as choresModel from "../models/chores.js";
import type * as noticesModel from "../models/notices.js";
import type { HouseholdNotice, NoticeInput } from "../models/notices.js";

/** A Chore row as the database stores it. */
interface ChoreRow {
  id: string;
  householdId: string;
  name: string;
  notes: string | null;
  category: string | null;
  assigneeId: string | null;
  dueDate: Date;
  completedAt: Date | null;
  completedById: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  repeat: "daily" | "weekly" | "biweekly" | "monthly" | null;
  recurredFromId: string | null;
}

interface ChoreHistoryRow {
  id: string;
  choreId: string;
  eventType: "created" | "completed" | "reopened" | "due_date_changed";
  dueDate: Date | null;
  actorId: string | null;
  createdAt: Date;
}

/** Test users' sign-up names: "ana" → "Ana Test". */
export const nameOf = (userId: string) => `${userId[0]!.toUpperCase()}${userId.slice(1)} Test`;

export const db = {
  households: [] as Household[],
  memberships: [] as Membership[],
  chores: [] as ChoreRow[],
  choreHistory: [] as ChoreHistoryRow[],
  notices: [] as HouseholdNotice[],
  clock: 0,
  /** Makes the next N household writes fail as if the invite code were taken. */
  codeCollisions: 0,
  reset() {
    db.households = [];
    db.memberships = [];
    db.chores = [];
    db.choreHistory = [];
    db.notices = [];
    db.clock = 0;
    db.codeCollisions = 0;
  },
  now: () => new Date(Date.UTC(2026, 9, 8, 12, 0, db.clock++)),
  addMembership(userId: string, householdId: string, role: MembershipRole): Membership {
    if (db.memberships.some((m) => m.userId === userId)) throw new UniqueConflictError();
    const now = db.now();
    const row: Membership = {
      userId,
      householdId,
      role,
      joinedAt: now,
      choreTypes: [],
      weeklyWorkload: null,
      noticesSeenAt: now,
      openToNomination: true,
      managerVoteForId: null,
    };
    db.memberships.push(row);
    return row;
  },
  addNotices(householdId: string, notices: readonly NoticeInput[]) {
    for (const n of notices) {
      db.notices.push({
        id: `notice-${db.notices.length + 1}`,
        householdId,
        kind: n.kind,
        personName: n.personName,
        recipientId: n.recipientId ?? null,
        actorId: n.actorId ?? null,
        choreName: n.choreName ?? null,
        createdAt: db.now(),
      });
    }
  },
  checkCode(inviteCode: string, exceptId?: string) {
    if (db.codeCollisions > 0) {
      db.codeCollisions--;
      throw new UniqueConflictError();
    }
    if (db.households.some((h) => h.inviteCode === inviteCode && h.id !== exceptId)) {
      throw new UniqueConflictError();
    }
  },
};

// models/memberships.ts

export const findMembershipByUser: typeof membershipsModel.findMembershipByUser = async (userId) =>
  db.memberships.find((m) => m.userId === userId) ?? null;

export const setChorePreferences: typeof membershipsModel.setChorePreferences = async (userId, data) => {
  const row = db.memberships.find((m) => m.userId === userId);
  if (!row) throw new Error("No Membership found");
  Object.assign(row, data);
  return row;
};

export const createMembership: typeof membershipsModel.createMembership = async ({ userId, householdId, role }) =>
  db.addMembership(userId, householdId, role);

export const removeMembership: typeof membershipsModel.removeMembership = async (userId, after) => {
  const gone = db.memberships.find((m) => m.userId === userId);
  if (!gone) throw new Error("No Membership found");
  const { householdId } = gone;
  db.memberships = db.memberships.filter((m) => m !== gone);
  if (!db.memberships.some((m) => m.householdId === householdId)) {
    // onDelete: Cascade takes the chores, their history and the notices with it.
    const choreIds = new Set(db.chores.filter((c) => c.householdId === householdId).map((c) => c.id));
    db.households = db.households.filter((h) => h.id !== householdId);
    db.chores = db.chores.filter((c) => !choreIds.has(c.id));
    db.choreHistory = db.choreHistory.filter((e) => !choreIds.has(e.choreId));
    db.notices = db.notices.filter((n) => n.householdId !== householdId);
    return { householdDeleted: true };
  }
  for (const chore of db.chores) {
    if (chore.householdId === householdId && chore.assigneeId === userId && !chore.completedAt) chore.assigneeId = null;
  }
  for (const m of db.memberships) {
    if (m.householdId === householdId && m.managerVoteForId === userId) m.managerVoteForId = null;
  }
  if (after.newOwnerId) {
    const owner = db.memberships.find((m) => m.userId === after.newOwnerId);
    if (owner) owner.role = "owner";
  }
  const household = db.households.find((h) => h.id === householdId);
  if (after.clearManager && household?.managerId === userId) household.managerId = null;
  db.addNotices(householdId, [{ kind: "member_left", personName: nameOf(userId) }, ...after.notices]);
  return { householdDeleted: false };
};

export const setNoticesSeen: typeof membershipsModel.setNoticesSeen = async (userId, seenAt) => {
  const row = db.memberships.find((m) => m.userId === userId);
  if (!row) throw new Error("No Membership found");
  row.noticesSeenAt = seenAt;
  return row;
};

export const setOpenToNomination: typeof membershipsModel.setOpenToNomination = async (userId, open, notices) => {
  const row = db.memberships.find((m) => m.userId === userId);
  if (!row) throw new Error("No Membership found");
  row.openToNomination = open;
  if (!open) {
    for (const m of db.memberships) {
      if (m.householdId === row.householdId && m.managerVoteForId === userId) m.managerVoteForId = null;
    }
  }
  db.addNotices(row.householdId, notices);
  return row;
};

export const setManagerVote: typeof membershipsModel.setManagerVote = async (userId, householdId, nomineeId, notices) => {
  if (nomineeId !== null && !db.memberships.some((m) => m.userId === nomineeId && m.householdId === householdId && m.openToNomination)) {
    return false;
  }
  const row = db.memberships.find((m) => m.userId === userId);
  if (!row) throw new Error("No Membership found");
  row.managerVoteForId = nomineeId;
  db.addNotices(householdId, notices);
  return true;
};

// models/notices.ts

export const findNoticesFor: typeof noticesModel.findNoticesFor = async (householdId, userId, after) =>
  db.notices
    .filter(
      (n) =>
        n.householdId === householdId &&
        n.createdAt > after &&
        (n.recipientId === userId || (n.recipientId === null && n.actorId !== userId)),
    )
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

export const createNotices: typeof noticesModel.createNotices = async (householdId, notices) => {
  db.addNotices(householdId, notices);
};

export const writeNotices: typeof noticesModel.writeNotices = async (_db, householdId, notices) => {
  db.addNotices(householdId, notices);
};

// models/households.ts

export const findHouseholdWithMembers: typeof householdsModel.findHouseholdWithMembers = (async (
  householdId: string,
) => {
  const row = db.households.find((h) => h.id === householdId);
  if (!row) throw new Error("No Household found");
  return {
    ...row,
    memberships: db.memberships
      .filter((m) => m.householdId === row.id)
      .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime())
      .map((m) => ({ ...m, user: { name: nameOf(m.userId) } })),
  };
}) as typeof householdsModel.findHouseholdWithMembers;

export const findHouseholdByInviteCode: typeof householdsModel.findHouseholdByInviteCode = async (inviteCode) =>
  db.households.find((h) => h.inviteCode === inviteCode) ?? null;

export const createHouseholdWithOwner: typeof householdsModel.createHouseholdWithOwner = async ({
  name,
  inviteCode,
  ownerId,
  managementStyle,
}) => {
  if (db.memberships.some((m) => m.userId === ownerId)) throw new UniqueConflictError();
  db.checkCode(inviteCode);
  const row: Household = {
    id: `00000000-0000-4000-8000-${String(db.households.length + 1).padStart(12, "0")}`,
    name,
    inviteCode,
    createdAt: db.now(),
    assignmentMethod: null,
    managementStyle,
    managerId: null,
  };
  db.households.push(row);
  db.addMembership(ownerId, row.id, "owner");
  return row;
};

export const setInviteCode: typeof householdsModel.setInviteCode = async (householdId, inviteCode) => {
  const row = db.households.find((h) => h.id === householdId);
  if (!row) throw new Error("No Household found");
  db.checkCode(inviteCode, row.id);
  row.inviteCode = inviteCode;
  return row;
};

export const setAssignmentMethod: typeof householdsModel.setAssignmentMethod = async (householdId, assignmentMethod) => {
  const row = db.households.find((h) => h.id === householdId);
  if (!row) throw new Error("No Household found");
  row.assignmentMethod = assignmentMethod;
  return row;
};

export const setManagementStyle: typeof householdsModel.setManagementStyle = async (householdId, managementStyle, notices) => {
  const row = db.households.find((h) => h.id === householdId);
  if (!row) throw new Error("No Household found");
  row.managementStyle = managementStyle;
  row.managerId = null;
  db.addNotices(householdId, notices);
  return row;
};

export const setElectedManager: typeof householdsModel.setElectedManager = async (
  householdId,
  expectedManagerId,
  managerId,
  notices,
) => {
  const row = db.households.find((h) => h.id === householdId);
  if (!row || row.managementStyle !== "election" || row.managerId !== expectedManagerId) return false;
  row.managerId = managerId;
  db.addNotices(householdId, notices);
  return true;
};

export const stepDownManager: typeof householdsModel.stepDownManager = async (householdId, managerId, notices) => {
  const row = db.households.find((h) => h.id === householdId);
  if (!row || row.managementStyle !== "election" || row.managerId !== managerId) return false;
  row.managerId = null;
  for (const m of db.memberships) {
    if (m.userId === managerId) m.openToNomination = false;
    if (m.householdId === householdId && m.managerVoteForId === managerId) m.managerVoteForId = null;
  }
  db.addNotices(householdId, notices);
  return true;
};

export const checkHouseholdTable: typeof householdsModel.checkHouseholdTable = async () => {};

// models/chores.ts

const person = (userId: string | null) => (userId ? { id: userId, name: nameOf(userId) } : null);

/** A chore row with its people, as the real model returns it. */
function withPeople(row: ChoreRow): choresModel.ChoreWithPeople {
  return {
    ...row,
    assignee: person(row.assigneeId),
    createdBy: person(row.createdById),
    completedBy: person(row.completedById),
  };
}

export const findChoresForHousehold: typeof choresModel.findChoresForHousehold = async (householdId, since) =>
  db.chores
    .filter(
      (c) =>
        c.householdId === householdId &&
        (c.completedAt === null || c.completedAt >= since || c.dueDate >= since),
    )
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime() || a.createdAt.getTime() - b.createdAt.getTime())
    .map(withPeople);

export const findChoresAssignedTo: typeof choresModel.findChoresAssignedTo = async (householdId, assigneeId) =>
  db.chores
    .filter((c) => c.householdId === householdId && c.assigneeId === assigneeId)
    .sort((a, b) => b.dueDate.getTime() - a.dueDate.getTime() || b.createdAt.getTime() - a.createdAt.getTime())
    .map(withPeople);

export const findChoreInHousehold: typeof choresModel.findChoreInHousehold = async (householdId, choreId) => {
  const row = db.chores.find((c) => c.id === choreId && c.householdId === householdId);
  return row ? withPeople(row) : null;
};

export const createChore: typeof choresModel.createChore = async (data) => {
  const now = db.now();
  const row: ChoreRow = {
    id: `00000000-0000-4000-9000-${String(db.chores.length + 1).padStart(12, "0")}`,
    ...data,
    category: data.category ?? null,
    repeat: data.repeat ?? null,
    recurredFromId: null,
    completedAt: null,
    completedById: null,
    createdAt: now,
    updatedAt: now,
  };
  db.chores.push(row);
  return withPeople(row);
};

export const updateChore: typeof choresModel.updateChore = async (choreId, data) => {
  const row = db.chores.find((c) => c.id === choreId);
  if (!row) throw new Error("No Chore found");
  Object.assign(row, data, { updatedAt: db.now() });
  return withPeople(row);
};

export const setChoreCompletion: typeof choresModel.setChoreCompletion = async (choreId, completion, next) => {
  const row = db.chores.find((c) => c.id === choreId);
  if (!row) throw new Error("No Chore found");
  Object.assign(row, completion, { updatedAt: db.now() });
  if (completion.completedAt === null) {
    const removed = new Set(db.chores.filter((c) => c.recurredFromId === choreId && !c.completedAt).map((c) => c.id));
    db.chores = db.chores.filter((c) => !removed.has(c.id));
    db.choreHistory = db.choreHistory.filter((e) => !removed.has(e.choreId));
  } else if (next) {
    const added = await createChore(next);
    db.chores.find((c) => c.id === added.id)!.recurredFromId = choreId;
    await createChoreHistoryEvent({ choreId: added.id, eventType: "created", dueDate: next.dueDate, actorId: completion.completedById });
  }
  return withPeople(row);
};

export const deleteChore: typeof choresModel.deleteChore = async (householdId, choreId) => {
  const gone = db.chores.find((c) => c.id === choreId && c.householdId === householdId);
  if (!gone) return;
  db.chores = db.chores.filter((c) => c !== gone);
  db.choreHistory = db.choreHistory.filter((e) => e.choreId !== choreId);
  // ON DELETE SET NULL: a chore its completion added stays, unlinked.
  for (const c of db.chores) if (c.recurredFromId === choreId) c.recurredFromId = null;
};

export const createChoreHistoryEvent: typeof choresModel.createChoreHistoryEvent =
  async (data) => {
    const row: ChoreHistoryRow = {
      id: `history-${db.choreHistory.length + 1}`,
      choreId: data.choreId,
      eventType: data.eventType,
      dueDate: data.dueDate ?? null,
      actorId: data.actorId ?? null,
      createdAt: db.now(),
    };

    db.choreHistory.push(row);

    const actor = row.actorId
      ? { id: row.actorId, name: nameOf(row.actorId) }
      : null;

    return { ...row, actor };
  };

export const findChoreHistory: typeof choresModel.findChoreHistory =
  async (choreId) =>
    db.choreHistory
      .filter((event) => event.choreId === choreId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((event) => ({
        ...event,
        actor: event.actorId
          ? { id: event.actorId, name: nameOf(event.actorId) }
          : null,
      }));
