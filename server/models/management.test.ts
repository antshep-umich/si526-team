// SCRUM-105 management style and SCRUM-62 manager writes, and targeted notices, against a stub
// Prisma client whose transaction runs the callback on the same stub.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHouseholdWithOwner, setElectedManager, setManagementStyle, stepDownManager } from "./households.js";
import { removeMembership, setManagerVote, setOpenToNomination } from "./memberships.js";
import { createNotices, findNoticesFor, type NoticeInput } from "./notices.js";

const { prisma } = vi.hoisted(() => {
  const prisma = {
    $transaction: vi.fn(),
    household: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    membership: { delete: vi.fn(), count: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn() },
    chore: { updateMany: vi.fn() },
    householdNotice: { create: vi.fn(), createMany: vi.fn(), findMany: vi.fn() },
  };
  return { prisma };
});
vi.mock("../db.js", () => ({ getPrisma: () => prisma }));

const invited: NoticeInput = { kind: "manager_invited", personName: "Cleo Test", recipientId: "cleo" };

beforeEach(() => {
  vi.resetAllMocks();
  prisma.$transaction.mockImplementation((work: (tx: typeof prisma) => unknown) => work(prisma));
});

describe("household management (SCRUM-105)", () => {
  it("creates a household with its style and its owner", async () => {
    await createHouseholdWithOwner({ name: "Maple", inviteCode: "ABCDEFGH", ownerId: "ana", managementStyle: "none" });

    expect(prisma.household.create).toHaveBeenCalledWith({
      data: {
        name: "Maple",
        inviteCode: "ABCDEFGH",
        managementStyle: "none",
        memberships: { create: { userId: "ana", role: "owner" } },
      },
    });
  });

  it("changes the style, clears the elected manager and writes the notices in one transaction", async () => {
    prisma.household.update.mockResolvedValue({ id: "h1" });

    await setManagementStyle("h1", "none", [invited]);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.household.update).toHaveBeenCalledWith({
      where: { id: "h1" },
      data: { managementStyle: "none", managerId: null },
    });
    expect(prisma.householdNotice.createMany).toHaveBeenCalledWith({ data: [{ householdId: "h1", ...invited }] });
  });
});

describe("the elected manager (SCRUM-62)", () => {
  it("sets the manager only if the manager is still who the caller saw, and then writes the notices", async () => {
    prisma.household.updateMany.mockResolvedValue({ count: 1 });

    expect(await setElectedManager("h1", null, "ben", [invited])).toBe(true);

    expect(prisma.household.updateMany).toHaveBeenCalledWith({
      where: { id: "h1", managementStyle: "election", managerId: null },
      data: { managerId: "ben" },
    });
    expect(prisma.householdNotice.createMany).toHaveBeenCalledWith({ data: [{ householdId: "h1", ...invited }] });
  });

  it("writes nothing when someone else got there first", async () => {
    prisma.household.updateMany.mockResolvedValue({ count: 0 });

    expect(await setElectedManager("h1", null, "ben", [invited])).toBe(false);

    expect(prisma.householdNotice.createMany).not.toHaveBeenCalled();
  });

  it("steps the manager down, out of the running, with the notices, in one transaction", async () => {
    prisma.household.updateMany.mockResolvedValue({ count: 1 });

    expect(await stepDownManager("h1", "ben", [invited])).toBe(true);

    expect(prisma.household.updateMany).toHaveBeenCalledWith({
      where: { id: "h1", managementStyle: "election", managerId: "ben" },
      data: { managerId: null },
    });
    expect(prisma.membership.update).toHaveBeenCalledWith({ where: { userId: "ben" }, data: { openToNomination: false } });
    expect(prisma.membership.updateMany).toHaveBeenCalledWith({
      where: { householdId: "h1", managerVoteForId: "ben" },
      data: { managerVoteForId: null },
    });
    expect(prisma.householdNotice.createMany).toHaveBeenCalledWith({ data: [{ householdId: "h1", ...invited }] });
  });

  it("steps nobody down who isn't the manager any more", async () => {
    prisma.household.updateMany.mockResolvedValue({ count: 0 });

    expect(await stepDownManager("h1", "ben", [invited])).toBe(false);

    expect(prisma.membership.update).not.toHaveBeenCalled();
    expect(prisma.householdNotice.createMany).not.toHaveBeenCalled();
  });

  it("writes invitation notices with a vote, only when the vote saves", async () => {
    prisma.membership.findFirst.mockResolvedValue({ userId: "cleo" });
    expect(await setManagerVote("ana", "h1", "cleo", [invited])).toBe(true);
    expect(prisma.householdNotice.createMany).toHaveBeenCalledWith({ data: [{ householdId: "h1", ...invited }] });

    prisma.householdNotice.createMany.mockClear();
    prisma.membership.findFirst.mockResolvedValue(null);
    expect(await setManagerVote("ana", "h1", "dan", [invited])).toBe(false);
    expect(prisma.householdNotice.createMany).not.toHaveBeenCalled();
  });

  it("writes invitation notices with an opt-out", async () => {
    prisma.membership.update.mockResolvedValue({ userId: "ben", householdId: "h1" });

    await setOpenToNomination("ben", false, [invited]);

    expect(prisma.householdNotice.createMany).toHaveBeenCalledWith({ data: [{ householdId: "h1", ...invited }] });
  });
});

describe("leaving with roles (SCRUM-105 AC12, SCRUM-62 AC14)", () => {
  it("promotes the new owner, clears the elected manager and writes the extra notices", async () => {
    prisma.membership.delete.mockResolvedValue({ userId: "ana", householdId: "h1", user: { name: "Ana Test" } });
    prisma.membership.count.mockResolvedValue(2);
    const owner: NoticeInput = { kind: "owner_changed", personName: "Ben Test" };

    await removeMembership("ana", { newOwnerId: "ben", clearManager: true, notices: [owner] });

    expect(prisma.membership.update).toHaveBeenCalledWith({ where: { userId: "ben" }, data: { role: "owner" } });
    expect(prisma.household.updateMany).toHaveBeenCalledWith({
      where: { id: "h1", managerId: "ana" },
      data: { managerId: null },
    });
    expect(prisma.householdNotice.create).toHaveBeenCalledWith({
      data: { householdId: "h1", kind: "member_left", personName: "Ana Test" },
    });
    expect(prisma.householdNotice.createMany).toHaveBeenCalledWith({ data: [{ householdId: "h1", ...owner }] });
  });

  it("leaves roles alone when there's nothing to hand on", async () => {
    prisma.membership.delete.mockResolvedValue({ userId: "ben", householdId: "h1", user: { name: "Ben Test" } });
    prisma.membership.count.mockResolvedValue(2);

    await removeMembership("ben", { newOwnerId: null, clearManager: false, notices: [] });

    expect(prisma.membership.update).not.toHaveBeenCalled();
    expect(prisma.household.updateMany).not.toHaveBeenCalled();
    expect(prisma.householdNotice.createMany).not.toHaveBeenCalled();
  });
});

describe("targeted notices", () => {
  it("finds the member's notices: theirs, and everyone's except the ones they caused", async () => {
    const after = new Date("2026-12-02T12:00:00Z");
    await findNoticesFor("h1", "ana", after);

    expect(prisma.householdNotice.findMany).toHaveBeenCalledWith({
      where: {
        householdId: "h1",
        createdAt: { gt: after },
        OR: [{ recipientId: "ana" }, { recipientId: null, OR: [{ actorId: null }, { actorId: { not: "ana" } }] }],
      },
      orderBy: { createdAt: "asc" },
    });
  });

  it("writes several notices at once, and nothing for none", async () => {
    await createNotices("h1", [invited]);
    expect(prisma.householdNotice.createMany).toHaveBeenCalledWith({ data: [{ householdId: "h1", ...invited }] });

    prisma.householdNotice.createMany.mockClear();
    await createNotices("h1", []);
    expect(prisma.householdNotice.createMany).not.toHaveBeenCalled();
  });
});
