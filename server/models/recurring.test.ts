// SCRUM-104 recurring chores and deleting chores, in the chore model, against a stub Prisma
// client whose transaction runs the callback on the same stub.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createChore, deleteChore, setChoreCompletion, updateChore } from "./chores.js";

const { prisma } = vi.hoisted(() => {
  const prisma = {
    $transaction: vi.fn(),
    chore: { create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
    choreHistory: { create: vi.fn() },
  };
  return { prisma };
});
vi.mock("../db.js", () => ({ getPrisma: () => prisma }));

const people = {
  assignee: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  completedBy: { select: { id: true, name: true } },
};
const at = new Date("2026-12-02T15:00:00Z");
const next = {
  householdId: "h1",
  name: "Take out trash",
  notes: "Blue bin",
  category: "trash",
  assigneeId: "ana",
  dueDate: new Date("2026-12-09T00:00:00Z"),
  createdById: "ana",
  repeat: "weekly" as const,
};

beforeEach(() => {
  vi.resetAllMocks();
  prisma.$transaction.mockImplementation((work: (tx: typeof prisma) => unknown) => work(prisma));
  prisma.chore.create.mockResolvedValue({ id: "c2" });
});

describe("recurring chores in the model", () => {
  it("saves how often a chore repeats when it's added and edited", async () => {
    await createChore({ ...next, dueDate: next.dueDate });
    expect(prisma.chore.create).toHaveBeenCalledWith({ data: next, include: people });

    await updateChore("c1", { name: "n", notes: null, assigneeId: "ana", dueDate: next.dueDate, category: null, repeat: null });
    expect(prisma.chore.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { name: "n", notes: null, assigneeId: "ana", dueDate: next.dueDate, category: null, repeat: null },
      include: people,
    });
  });

  it("marks a repeating chore done and adds the next one, with its history, in one transaction", async () => {
    await setChoreCompletion("c1", { completedAt: at, completedById: "ana" }, next);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.chore.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { completedAt: at, completedById: "ana" },
      include: people,
    });
    expect(prisma.chore.create).toHaveBeenCalledWith({ data: { ...next, recurredFromId: "c1" } });
    expect(prisma.choreHistory.create).toHaveBeenCalledWith({
      data: { choreId: "c2", eventType: "created", dueDate: next.dueDate, actorId: "ana" },
    });
  });

  it("marks a chore that doesn't repeat done without adding one", async () => {
    await setChoreCompletion("c1", { completedAt: at, completedById: "ana" });

    expect(prisma.chore.create).not.toHaveBeenCalled();
  });

  it("undoing removes the chore its completion added, if that one isn't done", async () => {
    await setChoreCompletion("c1", { completedAt: null, completedById: null });

    expect(prisma.chore.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { completedAt: null, completedById: null },
      include: people,
    });
    expect(prisma.chore.deleteMany).toHaveBeenCalledWith({ where: { recurredFromId: "c1", completedAt: null } });
  });

  it("deletes one chore, only in its household", async () => {
    await deleteChore("h1", "c1");

    expect(prisma.chore.deleteMany).toHaveBeenCalledWith({ where: { id: "c1", householdId: "h1" } });
  });
});
