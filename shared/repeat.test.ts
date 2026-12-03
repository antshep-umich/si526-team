// SCRUM-104 recurring chores: the Repeat options and the next due date.
import { describe, expect, it } from "vitest";
import { REPEAT_OPTIONS, nextDueDate, parseRepeat, repeatLabel } from "./repeat.js";

describe("Repeat options", { tags: ["SCRUM-104"] }, () => {
  it("AC1: Does not repeat first, then Daily, Weekly, Every 2 weeks and Monthly", () => {
    expect(REPEAT_OPTIONS.map((o) => o.label)).toEqual(["Does not repeat", "Daily", "Weekly", "Every 2 weeks", "Monthly"]);
    expect(REPEAT_OPTIONS[0]!.id).toBe("none");
  });

  it("AC2: says how often a chore repeats", () => {
    expect(repeatLabel("daily")).toBe("Repeats daily");
    expect(repeatLabel("weekly")).toBe("Repeats weekly");
    expect(repeatLabel("biweekly")).toBe("Repeats every 2 weeks");
    expect(repeatLabel("monthly")).toBe("Repeats monthly");
  });

  it("reads the form's value: none or missing is no repeat, anything else unknown is refused", () => {
    expect(parseRepeat("weekly")).toBe("weekly");
    for (const none of [undefined, null, "", "none"]) expect(parseRepeat(none)).toBeNull();
    for (const bad of ["yearly", 7, true]) expect(parseRepeat(bad)).toBeUndefined();
  });
});

describe("The next due date", { tags: ["SCRUM-104"] }, () => {
  it("AC3: is the previous due date plus the interval", () => {
    expect(nextDueDate("2026-12-31", "daily")).toBe("2027-01-01");
    expect(nextDueDate("2026-12-02", "weekly")).toBe("2026-12-09");
    expect(nextDueDate("2026-12-28", "biweekly")).toBe("2027-01-11");
    expect(nextDueDate("2026-11-15", "monthly")).toBe("2026-12-15");
  });

  it("AC7: a monthly chore due on a day the next month doesn't have lands on its last day", () => {
    expect(nextDueDate("2027-01-31", "monthly")).toBe("2027-02-28");
    expect(nextDueDate("2028-01-31", "monthly")).toBe("2028-02-29");
    expect(nextDueDate("2026-08-31", "monthly")).toBe("2026-09-30");
    expect(nextDueDate("2026-12-31", "monthly")).toBe("2027-01-31");
  });
});
