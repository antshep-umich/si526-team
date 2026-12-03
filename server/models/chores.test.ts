// The chore model's Prisma queries, against a stub Prisma client.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createChore,
  findChoreInHousehold,
  findChoresAssignedTo,
  findChoresForHousehold,
  setChoreCompletion,
  updateChore,
} from "./chores.js";

const { prisma } = vi.hoisted(() => ({
  prisma: {
    $transaction: vi.fn(),
    chore: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
  },
}));
vi.mock("../db.js", () => ({ getPrisma: () => prisma }));

const people = {
  assignee: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  completedBy: { select: { id: true, name: true } },
};

beforeEach(() => {
  vi.resetAllMocks();
  prisma.$transaction.mockImplementation((work: (tx: typeof prisma) => unknown) => work(prisma));
});

describe("chores model", () => {
  it("lists a household's chores that aren't done, or are done or due since a date, soonest due first", async () => {
    const since = new Date("2026-10-26T00:00:00Z");

    await findChoresForHousehold("h1", since);

    expect(prisma.chore.findMany).toHaveBeenCalledWith({
      where: {
        householdId: "h1",
        OR: [{ completedAt: null }, { completedAt: { gte: since } }, { dueDate: { gte: since } }],
      },
      include: people,
      orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
    });
  });

  it("lists every chore assigned to a person in a household, latest due first", async () => {
    await findChoresAssignedTo("h1", "ana");

    expect(prisma.chore.findMany).toHaveBeenCalledWith({
      where: { householdId: "h1", assigneeId: "ana" },
      include: people,
      orderBy: [{ dueDate: "desc" }, { createdAt: "desc" }],
    });
  });

  it("finds a chore only within the given household", async () => {
    await findChoreInHousehold("h1", "c1");

    expect(prisma.chore.findFirst).toHaveBeenCalledWith({ where: { id: "c1", householdId: "h1" }, include: people });
  });

  it("creates a chore with its people's names", async () => {
    const data = {
      householdId: "h1",
      name: "Take out trash",
      notes: null,
      assigneeId: "ana",
      dueDate: new Date("2026-10-30T00:00:00Z"),
      createdById: "ben",
    };

    await createChore(data);

    expect(prisma.chore.create).toHaveBeenCalledWith({ data, include: people });
  });

  it("updates what the Edit chore form changes", async () => {
    const dueDate = new Date("2026-11-02T00:00:00Z");

    await updateChore("c1", { name: "Recycling", notes: null, assigneeId: "ben", dueDate });

    expect(prisma.chore.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { name: "Recycling", notes: null, assigneeId: "ben", dueDate },
      include: people,
    });
  });

  it("sets and clears completion", async () => {
    const at = new Date("2026-10-29T15:00:00Z");

    await setChoreCompletion("c1", { completedAt: at, completedById: "ana" });
    await setChoreCompletion("c1", { completedAt: null, completedById: null });

    expect(prisma.chore.update).toHaveBeenNthCalledWith(1, {
      where: { id: "c1" },
      data: { completedAt: at, completedById: "ana" },
      include: people,
    });
    expect(prisma.chore.update).toHaveBeenNthCalledWith(2, {
      where: { id: "c1" },
      data: { completedAt: null, completedById: null },
      include: people,
    });
  });
});
