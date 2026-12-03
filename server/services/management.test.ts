// SCRUM-105 management styles and SCRUM-62's manager election, through the services with
// in-memory models.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, nameOf } from "../test/fakeModels.js";
import { addChore as createChore, editChore } from "./chores.js";
import { ServiceError } from "./errors.js";
import { createHousehold, findMembership, getHousehold, joinHousehold, leaveHousehold } from "./households.js";
import { householdRules, saveManagementStyle } from "./management.js";
import { becomeManager, getManagerElection, saveManagerVote, saveOpenToNomination, stepDown } from "./managerElection.js";
import { unseenNotices } from "./notices.js";
import { saveAssignmentMethod } from "./preferences.js";

vi.mock("../models/households.js", () => import("../test/fakeModels.js"));
vi.mock("../models/memberships.js", () => import("../test/fakeModels.js"));
vi.mock("../models/chores.js", () => import("../test/fakeModels.js"));
vi.mock("../models/notices.js", () => import("../test/fakeModels.js"));

const m = async (userId: string) => {
  const membership = await findMembership(userId);
  if (!membership) throw new Error(`${userId} has no household`);
  return membership;
};
const rules = async (userId: string) => householdRules(await getHousehold((await m(userId)).householdId));
const vote = async (voter: string, nominee: string | null) => saveManagerVote(await m(voter), nominee);
const messages = async (userId: string) => (await unseenNotices(await m(userId))).map((n) => `${n.kind}:${n.personName}`);
const seeAll = async (...userIds: string[]) => {
  for (const id of userIds) (await m(id)).noticesSeenAt = db.now();
};
const rejects = async (work: Promise<unknown>, code: string) => {
  const error = await work.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ServiceError);
  expect((error as ServiceError).code).toBe(code);
};

/** Ana owns a household of the given style; Ben, Cleo and Dan join it in that order. */
async function household(style: "owner" | "election" | "none") {
  const created = await createHousehold("ana", "Maple St House", style);
  for (const id of ["ben", "cleo", "dan"]) await joinHousehold(id, created.inviteCode);
}

beforeEach(() => {
  db.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
});

describe("creating a household", { tags: ["SCRUM-105"] }, () => {
  it("AC13: needs one of the three styles", async () => {
    await rejects(createHousehold("ana", "Maple St House", undefined), "VALIDATION_ERROR");
    await rejects(createHousehold("ana", "Maple St House", "manager"), "VALIDATION_ERROR");
  });

  it("AC2: Owner manages makes the owner the manager", async () => {
    await household("owner");
    expect(await rules("ben")).toMatchObject({ managementStyle: "owner", ownerId: "ana", managerId: "ana", invitedUserIds: [] });
  });

  it("AC3: Elect a manager starts with no manager", async () => {
    await household("election");
    expect(await rules("ben")).toMatchObject({ managementStyle: "election", managerId: null });
  });

  it("AC4: No manager has no manager", async () => {
    await household("none");
    expect(await rules("ben")).toMatchObject({ managementStyle: "none", managerId: null });
  });
});

describe("changing who manages chores", { tags: ["SCRUM-105"] }, () => {
  it("AC6: only the owner can change it", async () => {
    await household("election");
    await rejects(saveManagementStyle(await m("ben"), "none"), "FORBIDDEN");
    await rejects(saveManagementStyle(await m("ana"), "manager"), "VALIDATION_ERROR");
  });

  it("AC7: housemates are told who changed it; the owner isn't", async () => {
    await household("election");
    await seeAll("ana", "ben");
    await saveManagementStyle(await m("ana"), "none");
    expect(await messages("ben")).toEqual([`style_changed:${nameOf("ana")}`]);
    expect(await messages("ana")).toEqual([]);
  });

  it("saving the same style changes nothing and tells nobody", async () => {
    await household("none");
    await seeAll("ben");
    await saveManagementStyle(await m("ana"), "none");
    expect(await messages("ben")).toEqual([]);
  });

  it("AC8: to Owner manages, the owner takes over from an elected manager, who is told", async () => {
    await household("election");
    await becomeManager(await m("ben"));
    await seeAll("ben");
    await saveManagementStyle(await m("ana"), "owner");
    expect((await rules("ben")).managerId).toBe("ana");
    expect(await messages("ben")).toContain(`manager_replaced:${nameOf("ben")}`);
  });

  it("AC9, AC10: votes are kept while the household isn't electing, and count again when it is", async () => {
    await household("election");
    await vote("ben", "cleo");
    await vote("dan", "cleo");
    await saveManagementStyle(await m("ana"), "none");
    expect((await rules("ben")).invitedUserIds).toEqual([]);

    await seeAll("cleo");
    await saveManagementStyle(await m("ana"), "election");
    expect(await rules("ben")).toMatchObject({ managerId: null, invitedUserIds: ["cleo"] });
    expect(await messages("cleo")).toContain(`manager_invited:${nameOf("cleo")}`);
  });
});

describe("the household manager election", { tags: ["SCRUM-62"] }, () => {
  it("AC3: with no manager, the housemate with the most votes is invited and told once", async () => {
    await household("election");
    await seeAll("cleo");
    await vote("ben", "cleo");
    await vote("dan", "cleo");
    expect((await rules("ana")).invitedUserIds).toEqual(["cleo"]);
    expect(await messages("cleo")).toEqual([`manager_invited:${nameOf("cleo")}`]);
  });

  it("AC6: accepting makes them manager, tells everyone else, and tells the manager they replace", async () => {
    await household("election");
    await becomeManager(await m("ben"));
    await vote("ana", "cleo");
    await vote("dan", "cleo");
    await seeAll("ana", "ben", "cleo", "dan");

    const election = await becomeManager(await m("cleo"));

    expect(election.managerId).toBe("cleo");
    expect(await messages("ana")).toEqual([`manager_changed:${nameOf("cleo")}`]);
    expect(await messages("ben")).toEqual([`manager_changed:${nameOf("cleo")}`, `manager_replaced:${nameOf("ben")}`]);
    expect(await messages("cleo")).toEqual([]);
  });

  it("AC4, AC5: with a manager, only someone with more votes may take over", async () => {
    await household("election");
    await becomeManager(await m("ben"));
    await vote("dan", "ben");
    await vote("ana", "cleo");
    // ben 1, cleo 1: a tie keeps ben.
    await rejects(becomeManager(await m("cleo")), "MANAGER_ROLE_UNAVAILABLE");
    await vote("ben", "cleo");
    // cleo 2, ben 1: cleo may.
    expect((await becomeManager(await m("cleo"))).managerId).toBe("cleo");
  });

  it("AC8: when two accept at once, only the first becomes manager", async () => {
    await household("election");
    await vote("ana", "ben");
    await vote("ben", "cleo");
    const [first, second] = [await m("ben"), await m("cleo")];
    await becomeManager(first);
    await rejects(becomeManager(second), "MANAGER_ROLE_UNAVAILABLE");
    expect((await rules("ana")).managerId).toBe("ben");
  });

  it("AC9: with no manager, anyone may claim the role", async () => {
    await household("election");
    expect((await becomeManager(await m("dan"))).managerId).toBe("dan");
  });

  it("AC12: stepping down leaves no manager and invites the top remaining nominee", async () => {
    await household("election");
    await becomeManager(await m("ben"));
    await vote("dan", "ben");
    await vote("ana", "cleo");
    await seeAll("cleo");
    await stepDown(await m("ben"));
    // Stepping down takes ben out of the running too, like turning nomination off.
    expect(await rules("ana")).toMatchObject({ managerId: null, invitedUserIds: ["cleo"] });
    expect((await m("ben")).openToNomination).toBe(false);
    expect(await messages("cleo")).toEqual([`manager_invited:${nameOf("cleo")}`]);
  });

  it("only the manager can step down", async () => {
    await household("election");
    await becomeManager(await m("ben"));
    await rejects(stepDown(await m("cleo")), "FORBIDDEN");
  });

  it("AC14: the manager leaving invites the next nominee", async () => {
    await household("election");
    await becomeManager(await m("ben"));
    await vote("cleo", "ben");
    await vote("ana", "dan");
    await seeAll("dan");
    await leaveHousehold(await m("ben"));
    expect(await rules("ana")).toMatchObject({ managerId: null, invitedUserIds: ["dan"] });
    expect(await messages("dan")).toContain(`manager_invited:${nameOf("dan")}`);
  });

  it("AC7: an invited housemate says no by turning nomination off, and the next nominee is invited", async () => {
    await household("election");
    await vote("ana", "ben");
    await vote("dan", "ben");
    await vote("ben", "cleo");
    await seeAll("cleo");
    await saveOpenToNomination(await m("ben"), false);
    expect((await rules("ana")).invitedUserIds).toEqual(["cleo"]);
    expect(await messages("cleo")).toEqual([`manager_invited:${nameOf("cleo")}`]);
  });

  it("the election shows the style, the manager and who is invited", async () => {
    await household("election");
    await vote("ben", "cleo");
    expect(await getManagerElection(await m("ana"))).toMatchObject({
      managementStyle: "election",
      managerId: null,
      invitedUserIds: ["cleo"],
    });
  });
});

describe("when the owner leaves", { tags: ["SCRUM-105"] }, () => {
  it("AC12: in Owner manages, the longest-standing member becomes owner and manager", async () => {
    await household("owner");
    await seeAll("cleo");
    await leaveHousehold(await m("ana"));
    expect((await m("ben")).role).toBe("owner");
    expect((await rules("ben")).managerId).toBe("ben");
    expect(await messages("cleo")).toContain(`owner_and_manager_changed:${nameOf("ben")}`);
  });

  it("AC12: in the other styles, the longest-standing member becomes owner", async () => {
    await household("none");
    await seeAll("cleo");
    await leaveHousehold(await m("ana"));
    expect((await m("ben")).role).toBe("owner");
    expect(await messages("cleo")).toContain(`owner_changed:${nameOf("ben")}`);
  });
});

describe("the assigned method", { tags: ["SCRUM-105"] }, () => {
  it("AC11: only the manager may change it", async () => {
    await household("election");
    await becomeManager(await m("ben"));
    await rejects(saveAssignmentMethod(await m("ana"), "rotate"), "FORBIDDEN");
    expect((await saveAssignmentMethod(await m("ben"), "rotate")).assignmentMethod).toBe("rotate");
  });

  it("AC4: nobody may in a household with no manager", async () => {
    await household("none");
    await rejects(saveAssignmentMethod(await m("ana"), "rotate"), "FORBIDDEN");
  });
});

const input = (assigneeId: string) => ({ name: "Sweep porch", assigneeId, dueDate: "2026-12-05", notes: "", category: "" });

describe("editing chores", { tags: ["SCRUM-62"] }, () => {

  it("AC10: the manager may edit and reassign; the old and new assignees are told", async () => {
    await household("owner");
    const chore = await createChore(await m("ben"), input("ben"));
    await seeAll("ana", "ben", "cleo", "dan");

    await editChore(await m("ana"), chore.id, input("cleo"));

    expect(await messages("cleo")).toEqual([`chore_reassigned_to_you:${nameOf("cleo")}`]);
    expect(await messages("ben")).toEqual([`chore_reassigned_away:${nameOf("cleo")}`]);
    expect(await messages("dan")).toEqual([]);
    expect(await messages("ana")).toEqual([]);
  });

  it("AC11: a housemate who isn't the manager may not, even their own chore", async () => {
    await household("owner");
    const chore = await createChore(await m("ben"), input("ben"));
    await rejects(editChore(await m("ben"), chore.id, input("ben")), "NOT_ALLOWED_TO_EDIT");
  });

  it("AC13: nobody may while an election household has no manager", async () => {
    await household("election");
    const chore = await createChore(await m("ana"), input("ana"));
    await rejects(editChore(await m("ana"), chore.id, input("ben")), "NOT_ALLOWED_TO_EDIT");
  });

});

describe("editing chores without a manager", { tags: ["SCRUM-105"] }, () => {
  it("AC4: anyone may in a household with no manager", async () => {
    await household("none");
    const chore = await createChore(await m("ana"), input("ana"));
    expect((await editChore(await m("dan"), chore.id, input("dan"))).assigneeId).toBe("dan");
  });
});
