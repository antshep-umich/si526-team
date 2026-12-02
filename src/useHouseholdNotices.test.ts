// What each household notice says (SCRUM-75 AC8, SCRUM-62, SCRUM-105).
import { describe, expect, it } from "vitest";
import type { HouseholdNotice } from "./api/notices.ts";
import { noticeMessage } from "./useHouseholdNotices.ts";

const notice = (kind: HouseholdNotice["kind"], personName = "Ben Ito", choreName: string | null = null): HouseholdNotice => ({
  id: "n1",
  kind,
  personName,
  choreName,
  createdAt: "2026-12-02T12:00:00.000Z",
});

describe("household notices", () => {
  it.each([
    [notice("member_left"), "Ben Ito left the household."],
    [notice("manager_changed"), "Ben Ito is now the household manager."],
    [notice("manager_replaced"), "You're no longer the household manager."],
    [notice("manager_invited"), "Your housemates voted for you to manage chores."],
    [notice("chore_reassigned_to_you", "Ben Ito", "Sweep porch"), "Sweep porch was reassigned to you."],
    [notice("chore_reassigned_away", "Cleo Park", "Sweep porch"), "Sweep porch was reassigned to Cleo Park."],
    [notice("style_changed", "Ana Lopez"), "Ana Lopez changed who manages chores."],
    [notice("owner_changed"), "Ben Ito is now the household owner."],
    [notice("owner_and_manager_changed"), "Ben Ito is now the household owner and manager."],
  ])("%#: %s", (n, message) => {
    expect(noticeMessage(n)).toBe(message);
  });
});
