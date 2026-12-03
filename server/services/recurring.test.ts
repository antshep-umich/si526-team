// SCRUM-104 recurring chores, and deleting a chore, through the services with in-memory models.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../test/fakeModels.js";
import { addChore, completeChore, deleteChore, editChore, getChoreHistory, listChores, undoChore } from "./chores.js";
import { ServiceError } from "./errors.js";
import { createHousehold, findMembership, joinHousehold } from "./households.js";

vi.mock("../models/households.js", () => import("../test/fakeModels.js"));
vi.mock("../models/memberships.js", () => import("../test/fakeModels.js"));
vi.mock("../models/chores.js", () => import("../test/fakeModels.js"));
vi.mock("../models/notices.js", () => import("../test/fakeModels.js"));

const m = async (userId: string) => (await findMembership(userId))!;
const form = (overrides: Record<string, unknown> = {}) => ({
  name: "Take out trash",
  assigneeId: "ben",
  dueDate: "2026-12-04",
  notes: "Blue bin",
  category: "trash",
  repeat: "weekly",
  ...overrides,
});
const open = async () => (await listChores(await m("ana"), "2026-11-01")).filter((c) => !c.completedAt);
const codeOf = (work: Promise<unknown>) => work.then(() => "ok", (e: unknown) => (e as ServiceError).code);

/** Ana owns the household and manages chores; Ben and Cleo live there too. */
beforeEach(async () => {
  db.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
  const { inviteCode } = await createHousehold("ana", "Maple St House", "owner");
  await joinHousehold("ben", inviteCode);
  await joinHousehold("cleo", inviteCode);
});

describe("Recurring chores", { tags: ["SCRUM-104"] }, () => {
  it("AC2: saves how often a chore repeats, and changes it on edit", async () => {
    const chore = await addChore(await m("cleo"), form());
    expect(chore.repeat).toBe("weekly");
    expect((await editChore(await m("ana"), chore.id, form({ repeat: "monthly" }))).repeat).toBe("monthly");
  });

  it("AC1: a chore doesn't repeat unless asked, and only the five options are accepted", async () => {
    expect((await addChore(await m("ana"), form({ repeat: undefined }))).repeat).toBeNull();
    expect((await addChore(await m("ana"), form({ repeat: "none" }))).repeat).toBeNull();
    expect(await codeOf(addChore(await m("ana"), form({ repeat: "yearly" })))).toBe("VALIDATION_ERROR");
  });

  it("AC3: marking it done records it and adds the next one, the same but due one interval later", async () => {
    const chore = await addChore(await m("ana"), form());

    await completeChore(await m("ben"), chore.id);

    const [next] = await open();
    expect(next).toMatchObject({ name: "Take out trash", notes: "Blue bin", category: "trash", assigneeId: "ben", repeat: "weekly" });
    expect(next!.dueDate.toISOString().slice(0, 10)).toBe("2026-12-11");
    expect((await getChoreHistory(await m("ana"), chore.id)).history.map((e) => e.eventType)).toContain("completed");
    expect((await getChoreHistory(await m("ana"), next!.id)).history.map((e) => e.eventType)).toEqual(["created"]);
  });

  it("AC3: marking it done twice adds only one", async () => {
    const chore = await addChore(await m("ana"), form());
    await completeChore(await m("ben"), chore.id);
    await completeChore(await m("ben"), chore.id);
    expect(await open()).toHaveLength(1);
  });

  it("AC4: set to Does not repeat, completing it adds nothing", async () => {
    const chore = await addChore(await m("ana"), form());
    await editChore(await m("ana"), chore.id, form({ repeat: "none" }));

    await completeChore(await m("ben"), chore.id);

    expect(await open()).toEqual([]);
  });

  it("AC6: undoing a done removes the chore it added", async () => {
    const chore = await addChore(await m("ana"), form());
    await completeChore(await m("ben"), chore.id);

    await undoChore(await m("ben"), chore.id);

    const left = await open();
    expect(left.map((c) => c.id)).toEqual([chore.id]);
  });

  it("AC6: undoing keeps the next chore if it's been marked done already", async () => {
    const chore = await addChore(await m("ana"), form());
    await completeChore(await m("ben"), chore.id);
    const [next] = await open();
    await completeChore(await m("ben"), next!.id);

    await undoChore(await m("ben"), chore.id);

    expect(db.chores.some((c) => c.id === next!.id)).toBe(true);
  });

  it("AC7: a monthly chore due Jan 31 is next due on the last day of February", async () => {
    vi.setSystemTime(new Date("2027-01-30T12:00:00Z"));
    const chore = await addChore(await m("ana"), form({ dueDate: "2027-01-31", repeat: "monthly" }));
    await completeChore(await m("ben"), chore.id);
    const [next] = (await listChores(await m("ana"), "2027-01-01")).filter((c) => !c.completedAt);
    expect(next!.dueDate.toISOString().slice(0, 10)).toBe("2027-02-28");
  });

  it("AC5: deleting a recurring chore deletes only it; nothing is added, and past ones stay", async () => {
    const chore = await addChore(await m("ana"), form());
    await completeChore(await m("ben"), chore.id);
    const [next] = await open();

    await deleteChore(await m("ana"), next!.id);

    expect(await open()).toEqual([]);
    expect(db.chores.map((c) => c.id)).toEqual([chore.id]);
  });
});

describe("Deleting a chore", () => {
  it("is for those who may edit it: the household manager here", async () => {
    const chore = await addChore(await m("ben"), form());
    expect(await codeOf(deleteChore(await m("ben"), chore.id))).toBe("NOT_ALLOWED_TO_EDIT");
    await deleteChore(await m("ana"), chore.id);
    expect(db.chores).toEqual([]);
  });

  it("can't reach another household's chore", async () => {
    await createHousehold("dan", "Elm St House", "none");
    const chore = await addChore(await m("ana"), form());
    expect(await codeOf(deleteChore(await m("dan"), chore.id))).toBe("CHORE_NOT_FOUND");
  });
});
