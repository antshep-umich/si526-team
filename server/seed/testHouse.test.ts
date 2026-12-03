import { describe, expect, it } from "vitest";
import { parseChorePreferences, parseChoreType } from "../../shared/preferences.js";
import { invitedMembers, managerOf } from "../../shared/management.js";
import { TEST_PEOPLE, seedTarget, teamToday, testHouseChores, testHouseElection, type SeedChore } from "./testHouse.js";

describe("test household seed", () => {
  it("writes to a preview's or production's database, or to the dev database when asked", () => {
    expect(seedTarget({ VERCEL: "1", VERCEL_ENV: "preview" }, [])).toBe("preview");
    expect(seedTarget({ VERCEL: "1", VERCEL_ENV: "production" }, [])).toBe("production");
    expect(seedTarget({ VERCEL: "1", VERCEL_ENV: "development" }, [])).toBeNull();
    expect(seedTarget({ VERCEL: "1" }, ["--local"])).toBeNull();
    expect(seedTarget({}, [])).toBeNull();
    expect(seedTarget({}, ["--local"])).toBe("local");
  });

  it("counts today in Michigan, not on the build server", () => {
    // 2 AM UTC on Nov 13 is still the evening of Nov 12 in Ann Arbor.
    expect(teamToday(new Date("2026-11-13T02:00:00Z"))).toBe("2026-11-12");
  });

  it("dates the chores from today, with histories that match them", () => {
    const today = "2026-11-12";
    const chores = testHouseChores(today);
    const endOfToday = Date.parse(`${today}T00:00:00Z`) + 86_400_000;

    for (const chore of chores) {
      const times = chore.events.map((event) => event.createdAt.getTime());
      expect(times, chore.name).toEqual([...times].sort((a, b) => a - b));
      expect(Math.max(...times), chore.name).toBeLessThan(endOfToday);
      expect(chore.events[0], chore.name).toMatchObject({ eventType: "created", createdAt: chore.createdAt });
      const last = chore.events.at(-1)!;
      if (chore.completedAt) expect(last, chore.name).toMatchObject({ eventType: "completed", createdAt: chore.completedAt });
      else expect(last.eventType, chore.name).not.toBe("completed");
    }

    const status = (chore: SeedChore) =>
      chore.completedAt
        ? chore.completedAt.toISOString().slice(0, 10) > chore.dueDate ? "late" : "done"
        : chore.dueDate < today ? "overdue" : "to do";
    expect(new Set(chores.map(status))).toEqual(new Set(["to do", "overdue", "done", "late"]));

    const rescheduled = chores.find((chore) => chore.name === "Wipe down the kitchen counters")!;
    expect(rescheduled.dueDate).toBe("2026-11-06");
    expect(rescheduled.events.map((event) => [event.eventType, event.dueDate])).toEqual([
      ["created", "2026-11-05"],
      ["due_date_changed", "2026-11-06"],
      ["completed", "2026-11-06"],
      ["reopened", "2026-11-06"],
      ["completed", "2026-11-06"],
    ]);
  });

  it("gives chores categories and everyone chore preferences, so Add chore has suggestions (SCRUM-61, SCRUM-64)", () => {
    const chores = testHouseChores("2026-11-12");
    const categories = chores.map((chore) => chore.category).filter((category) => category !== null);

    expect(categories.length).toBeGreaterThan(chores.length / 2);
    for (const category of categories) expect(parseChoreType(category)).toBe(category);
    for (const person of Object.values(TEST_PEOPLE)) {
      const preferences = { choreTypes: [...person.choreTypes], weeklyWorkload: person.weeklyWorkload };
      expect(parseChorePreferences(preferences), person.name).not.toBeNull();
      expect(person.choreTypes.length, person.name).toBeGreaterThan(0);
    }
    // Someone prefers the unassigned chore, so picking it up shows a suggestion (SCRUM-75 AC4).
    const unassigned = chores.filter((chore) => chore.assignee === null);
    expect(unassigned).toHaveLength(1);
    expect(unassigned[0]!.completedAt).toBeNull();
    expect(Object.values(TEST_PEOPLE).some((p) => (p.choreTypes as readonly string[]).includes(unassigned[0]!.category!))).toBe(true);
  });

  it("is an election household that Test_User manages, with every other member's vote (SCRUM-62, SCRUM-105)", () => {
    const ids = { you: "u-you", first: "u-first", second: "u-second" };
    const { household, votes } = testHouseElection(ids);

    expect(household).toEqual({ managementStyle: "election", managerId: "u-you" });
    expect(votes).toEqual({ you: null, first: "u-you", second: "u-you" });
    // Nobody has more votes than the manager, so nobody is invited.
    const members = (Object.keys(ids) as (keyof typeof ids)[]).map((p) => ({ userId: ids[p], openToNomination: true, voteFor: votes[p] }));
    expect(managerOf({ ...household, ownerId: ids.you, electedManagerId: household.managerId })).toBe("u-you");
    expect(invitedMembers(members, household.managerId)).toEqual([]);
  });

  it("has a few open chores that repeat, and no done one that does (SCRUM-104)", () => {
    const chores = testHouseChores("2026-12-02");
    const repeating = chores.filter((c) => c.repeat);
    expect(repeating.map((c) => [c.name, c.repeat])).toEqual([
      ["Water the plants", "weekly"],
      ["Take out the trash", "weekly"],
      ["Clean out the fridge", "monthly"],
    ]);
    // A done repeating chore would need the next one already; the seed doesn't add those.
    expect(repeating.every((c) => c.completedAt === null)).toBe(true);
  });
});
