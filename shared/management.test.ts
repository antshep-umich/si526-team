// SCRUM-105 management styles and SCRUM-62's election rules, as pure functions shared by the
// server and the app.
import { describe, expect, it } from "vitest";
import { canEditChore } from "./chores.js";
import { MANAGEMENT_STYLES, invitedMembers, managerOf, parseManagementStyle } from "./management.js";

const member = (userId: string, voteFor: string | null, openToNomination = true) => ({ userId, voteFor, openToNomination });

describe("management styles", { tags: ["SCRUM-105"] }, () => {
  it("lists the three styles in order with the story's words", () => {
    expect(MANAGEMENT_STYLES).toEqual([
      { id: "owner", label: "Owner manages", description: "Only the household owner edits and reassigns chores." },
      { id: "election", label: "Elect a manager", description: "Housemates vote. Only the manager edits and reassigns chores." },
      { id: "none", label: "No manager", description: "Anyone can edit and reassign any chore." },
    ]);
  });

  it("parses only the three style ids", () => {
    expect(parseManagementStyle("owner")).toBe("owner");
    expect(parseManagementStyle("election")).toBe("election");
    expect(parseManagementStyle("none")).toBe("none");
    for (const bad of ["manager", "", null, 1, undefined]) expect(parseManagementStyle(bad)).toBeNull();
  });

  it("AC2: in Owner manages, the owner is the manager", () => {
    expect(managerOf({ managementStyle: "owner", ownerId: "ana", electedManagerId: "ben" })).toBe("ana");
  });

  it("AC3: in Elect a manager, the elected manager (or nobody) is the manager", () => {
    expect(managerOf({ managementStyle: "election", ownerId: "ana", electedManagerId: "ben" })).toBe("ben");
    expect(managerOf({ managementStyle: "election", ownerId: "ana", electedManagerId: null })).toBeNull();
  });

  it("AC4: in No manager, nobody is the manager", () => {
    expect(managerOf({ managementStyle: "none", ownerId: "ana", electedManagerId: "ben" })).toBeNull();
  });
});

describe("who may edit and reassign chores", { tags: ["SCRUM-105", "SCRUM-62"] }, () => {
  it("in No manager, anyone may", () => {
    expect(canEditChore({ managementStyle: "none", managerId: null }, "ben")).toBe(true);
  });

  it("in Owner manages and Elect a manager, only the manager may", () => {
    expect(canEditChore({ managementStyle: "owner", managerId: "ana" }, "ana")).toBe(true);
    expect(canEditChore({ managementStyle: "owner", managerId: "ana" }, "ben")).toBe(false);
    expect(canEditChore({ managementStyle: "election", managerId: "ben" }, "ben")).toBe(true);
    expect(canEditChore({ managementStyle: "election", managerId: "ben" }, "ana")).toBe(false);
  });

  it("in Elect a manager with no manager yet, nobody may", () => {
    expect(canEditChore({ managementStyle: "election", managerId: null }, "ana")).toBe(false);
  });
});

describe("who is invited to become household manager", { tags: ["SCRUM-62"] }, () => {
  it("AC3: with no manager, the housemate with the most votes", () => {
    const members = [member("ana", "ben"), member("ben", "ana"), member("cleo", "ana")];
    expect(invitedMembers(members, null)).toEqual(["ana"]);
  });

  it("AC8: with no manager, everyone tied for the most votes", () => {
    const members = [member("ana", "ben"), member("ben", "ana"), member("cleo", null)];
    expect(invitedMembers(members, null)).toEqual(["ana", "ben"]);
  });

  it("nobody, while nobody has a vote", () => {
    expect(invitedMembers([member("ana", null), member("ben", null)], null)).toEqual([]);
  });

  it("AC4: with a manager, a housemate with more votes than the manager", () => {
    const members = [member("ana", "ben"), member("ben", "cleo"), member("cleo", "ben"), member("dan", "cleo")];
    // ben (the manager) has 2, cleo has 2: a tie.
    expect(invitedMembers(members, "ben")).toEqual([]);
    const overtaken = [member("ana", "cleo"), member("ben", "cleo"), member("cleo", "ben"), member("dan", "cleo")];
    expect(invitedMembers(overtaken, "ben")).toEqual(["cleo"]);
  });

  it("AC5: a housemate who only ties the manager isn't invited", () => {
    const members = [member("ana", "ben"), member("ben", null), member("cleo", "dan"), member("dan", null)];
    expect(invitedMembers(members, "ben")).toEqual([]);
  });

  it("ignores votes for someone who isn't open to nomination", () => {
    const members = [member("ana", "ben"), member("ben", null, false), member("cleo", "ben"), member("dan", "cleo")];
    expect(invitedMembers(members, null)).toEqual(["cleo"]);
  });

  it("never invites the manager", () => {
    const members = [member("ana", "ben"), member("ben", null), member("cleo", "ben")];
    expect(invitedMembers(members, "ben")).toEqual([]);
  });
});
