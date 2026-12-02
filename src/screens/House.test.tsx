// The House tab (SCRUM-74, src/screens/House.tsx) and the dropdown under each housemate
// (SCRUM-63, HousemateDetails.tsx). Opening the tab from the tab bar, and your profile from
// "Edit preferences", are tested through App (src/App.test.tsx).
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HouseholdMember } from "../../shared/api.ts";
import type { ChoreType } from "../../shared/preferences.ts";
import type { Household } from "../api/households.ts";
import type { Chore } from "../chores.ts";
import { ToastProvider } from "../components/Toast.tsx";
import { POLL_INTERVAL_MS } from "../usePolling.ts";
import House from "./House.tsx";
import { joinedDate, preferredChoreLabels, weekSummary } from "./HousemateDetails.tsx";

const { getCurrentHousehold, listChores, becomeManager, stepDown } = vi.hoisted(() => ({
  getCurrentHousehold: vi.fn(),
  listChores: vi.fn(),
  becomeManager: vi.fn(),
  stepDown: vi.fn(),
}));
vi.mock("../api/managerElection.ts", () => ({ becomeManager, stepDown }));
vi.mock("../api/households.ts", () => ({ getCurrentHousehold }));
vi.mock("../api/chores.ts", () => ({ listChores, completeChore: vi.fn(), undoChore: vi.fn() }));

const member = (userId: string, name: string, choreTypes: ChoreType[] = []): HouseholdMember => ({
  userId,
  name,
  role: "member" as const,
  joinedAt: "2026-10-17T00:00:00.000Z",
  choreTypes,
});

const household: Household = {
  id: "h1",
  name: "Maple St House",
  inviteCode: "K7Q2MXAB",
  assignmentMethod: null,
  managementStyle: "none",
  managerId: null,
  invitedUserIds: [],
  createdAt: "2026-10-17T00:00:00.000Z",
  role: "member",
  members: [member("u-sam", "Sam Ito"), member("u-ana", "Ana Lopez"), member("u-priya", "Priya Shah")],
};

function renderHouse(shown?: Household) {
  if (shown) getCurrentHousehold.mockResolvedValue({ ok: true, household: shown });
  const onOpenProfile = vi.fn();
  const onHouseholdChange = vi.fn();
  render(
    <ToastProvider>
      <House userId="u-ana" onOpenProfile={onOpenProfile} onHouseholdChange={onHouseholdChange} />
    </ToastProvider>,
  );
  return { onOpenProfile, onHouseholdChange };
}

const managerCard = () => screen.findByRole("region", { name: "Household manager" });
const election = (managerId: string | null, invitedUserIds: string[] = []): Household => ({
  ...household,
  managementStyle: "election",
  managerId,
  invitedUserIds,
});

const housemates = () => screen.getByRole("list");

beforeEach(() => {
  getCurrentHousehold.mockReset();
  getCurrentHousehold.mockResolvedValue({ ok: true, household });
  listChores.mockReset();
  listChores.mockResolvedValue({ ok: true, chores: [] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("House page", { tags: ["SCRUM-74"] }, () => {
  it("AC1: shows the household name, member count, and each housemate with initials and name; the user is labeled You", async () => {
    renderHouse();

    expect(await screen.findByRole("heading", { level: 1, name: "Maple St House" })).toBeInTheDocument();
    expect(screen.getByText("3 members")).toBeInTheDocument();
    const rows = within(housemates()).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(["ALAna LopezYou", "SISam Ito", "PSPriya Shah"]);
    expect(within(rows[0]!).getByRole("img", { name: "Ana Lopez" })).toHaveTextContent("AL");
  });

  it("AC1: says 1 member for a household of one", async () => {
    getCurrentHousehold.mockResolvedValue({ ok: true, household: { ...household, members: [member("u-ana", "Ana Lopez")] } });
    renderHouse();

    expect(await screen.findByText("1 member")).toBeInTheDocument();
  });

  it("AC2: selecting a housemate drops down their profile, and selecting them again rolls it up", async () => {
    renderHouse();
    const sam = await screen.findByRole("button", { name: "Sam Ito" });
    expect(sam).toHaveAttribute("aria-expanded", "false");

    await userEvent.click(sam);

    expect(sam).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByText("Preferred chores:")).toBeInTheDocument();
    expect(screen.getByText("This week:")).toBeInTheDocument();
    expect(screen.getByText("Joined:")).toBeInTheDocument();

    await userEvent.click(sam);
    expect(sam).toHaveAttribute("aria-expanded", "false");
  });

  it('AC3: with no manager, the card shows "No Household Manager assigned" and a "Become household manager" button', async () => {
    renderHouse(election(null));

    const card = await managerCard();
    expect(card).toHaveTextContent("No Household Manager assigned");
    expect(within(card).getByRole("button", { name: "Become household manager" })).toBeInTheDocument();
  });

  it("AC3: the card shows the household manager", async () => {
    renderHouse(election("u-sam"));

    const card = await managerCard();
    expect(card).toHaveTextContent("Household managerSam Ito");
    expect(within(card).queryByRole("button", { name: "Become household manager" })).not.toBeInTheDocument();
  });

  it("AC1: the household manager has the Household manager chip in the roster", async () => {
    renderHouse(election("u-sam"));

    await screen.findByRole("list");
    const rows = within(housemates()).getAllByRole("listitem");
    expect(within(rows[1]!).getByText("Household manager")).toBeInTheDocument();
    expect(within(rows[0]!).queryByText("Household manager")).not.toBeInTheDocument();
  });

  it('AC4: "Invite housemates" shows the invite code with a share button', async () => {
    renderHouse();

    await userEvent.click(await screen.findByRole("button", { name: "Invite housemates" }));

    const card = screen.getByRole("region", { name: "Invite code" });
    expect(card).toHaveTextContent("K7Q2MXAB");
    expect(within(card).getByRole("button", { name: "Share invite link" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Invite housemates" })).not.toBeInTheDocument();
  });

  it("AC4: sharing opens the share sheet with the household's /join link", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, share, clipboard: navigator.clipboard });
    renderHouse();

    await userEvent.click(await screen.findByRole("button", { name: "Invite housemates" }));
    await userEvent.click(screen.getByRole("button", { name: "Share invite link" }));

    expect(share).toHaveBeenCalledWith({
      title: "Join Maple St House",
      text: "Join Maple St House on JAALS Chore Tracker.",
      url: `${window.location.origin}/join/K7Q2MXAB`,
    });
  });

  it("does nothing when the share sheet is closed", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("Share canceled", "AbortError"));
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, share, clipboard: { writeText } });
    renderHouse();

    await userEvent.click(await screen.findByRole("button", { name: "Invite housemates" }));
    await userEvent.click(screen.getByRole("button", { name: "Share invite link" }));

    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it('AC5: without a share sheet, the link is copied and "Invite link copied." shows', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, share: undefined, clipboard: { writeText } });
    renderHouse();

    await userEvent.click(await screen.findByRole("button", { name: "Invite housemates" }));
    await userEvent.click(screen.getByRole("button", { name: "Share invite link" }));

    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/join/K7Q2MXAB`);
    expect(screen.getByRole("status")).toHaveTextContent("Invite link copied.");
  });

  it("AC6: has no way to leave the household (that's on the profile page)", async () => {
    renderHouse();
    await screen.findByRole("list");
    await userEvent.click(screen.getByRole("button", { name: "Invite housemates" }));

    expect(screen.queryByRole("button", { name: /leave/i })).not.toBeInTheDocument();
  });

  it('AC7: when the page fails to load, says so with a "Retry" button that loads it again', async () => {
    getCurrentHousehold.mockResolvedValueOnce({ ok: false, code: "NETWORK_ERROR" });
    renderHouse();

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't load your household. Please try again.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Maple St House" })).toBeInTheDocument();
  });

  it("shows housemates who join without a refresh, and keeps the page as it is when a check fails", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    renderHouse();
    await screen.findByRole("list");
    await userEvent.click(screen.getByRole("button", { name: "Invite housemates" }));

    getCurrentHousehold.mockResolvedValueOnce({ ok: false, code: "NETWORK_ERROR" });
    await act(() => vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("3 members")).toBeInTheDocument();

    getCurrentHousehold.mockResolvedValueOnce({
      ok: true,
      household: { ...household, members: [...household.members, member("u-jo", "Jo Park")] },
    });
    await act(() => vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS));

    expect(screen.getByText("4 members")).toBeInTheDocument();
    expect(within(housemates()).getByRole("button", { name: "Jo Park" })).toBeInTheDocument();
    // The invite card stays open: nothing reloads in front of the user.
    expect(screen.getByRole("region", { name: "Invite code" })).toBeInTheDocument();
  });
});

// Thursday, Oct 29 2026; the week is Monday Oct 26 to Sunday Nov 1.
const NOW = new Date("2026-10-29T12:00:00");

function chore(id: string, assigneeId: string, dueDate: string, completedAt: string | null = null): Chore {
  return {
    id,
    name: id,
    notes: null,
    dueDate,
    assignee: { userId: assigneeId, name: assigneeId },
    createdBy: null,
    createdAt: "2026-10-01T12:00:00.000Z",
    completedAt,
    completedBy: null,
  };
}

const withMembers = (...members: HouseholdMember[]): Household => ({ ...household, members });
const ana = (choreTypes: ChoreType[] = []) => member("u-ana", "Ana Lopez", choreTypes);
const sam = (choreTypes: ChoreType[] = []) => member("u-sam", "Sam Ito", choreTypes);

async function openRow(name: string) {
  await userEvent.click(await screen.findByRole("button", { name }));
}

describe("Preferred chores on the House tab", { tags: ["SCRUM-63"] }, () => {
  it("AC1: a housemate's dropdown lists their preferred chores A to Z, view only", async () => {
    getCurrentHousehold.mockResolvedValue({ ok: true, household: withMembers(ana(), sam(["yard", "bathroom", "dishes"])) });
    renderHouse();

    await openRow("Sam Ito");

    const list = await screen.findByRole("list", { name: "Sam Ito’s preferred chores" });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Bathroom", "Dishes", "Yard Work"]);
    expect(within(list).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /preferences/ })).not.toBeInTheDocument();
  });

  it("AC2: your own row shows your preferred chores with an \"Edit preferences\" link", async () => {
    getCurrentHousehold.mockResolvedValue({ ok: true, household: withMembers(ana(["laundry", "cooking"]), sam()) });
    renderHouse();

    await openRow("Ana Lopez (You)");

    const list = await screen.findByRole("list", { name: "Your preferred chores" });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Cooking", "Laundry"]);
    expect(screen.getByRole("button", { name: "Edit preferences" })).toBeInTheDocument();
  });

  it("AC3: \"Edit preferences\" opens your chore preferences", async () => {
    getCurrentHousehold.mockResolvedValue({ ok: true, household: withMembers(ana(["laundry"]), sam()) });
    const { onOpenProfile } = renderHouse();

    await openRow("Ana Lopez (You)");
    await userEvent.click(await screen.findByRole("button", { name: "Edit preferences" }));

    expect(onOpenProfile).toHaveBeenCalledOnce();
  });

  it("AC4: a housemate's changed preferences show up without a refresh", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getCurrentHousehold.mockResolvedValue({ ok: true, household: withMembers(ana(), sam(["yard"])) });
    renderHouse();
    await openRow("Sam Ito");
    await screen.findByText("Yard Work");

    getCurrentHousehold.mockResolvedValue({ ok: true, household: withMembers(ana(), sam(["mopping"])) });
    await act(() => vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS));

    expect(await screen.findByText("Mopping")).toBeInTheDocument();
    expect(screen.queryByText("Yard Work")).not.toBeInTheDocument();
  });

  it("AC6: a housemate with none says \"[Name] hasn’t picked any preferred chores yet.\"", async () => {
    getCurrentHousehold.mockResolvedValue({ ok: true, household: withMembers(ana(), sam()) });
    renderHouse();

    await openRow("Sam Ito");

    expect(await screen.findByText("Sam Ito hasn’t picked any preferred chores yet.")).toBeInTheDocument();
  });

  it("AC7: with none of your own, says \"You haven’t picked any preferred chores yet.\" with a \"Set preferences\" link", async () => {
    getCurrentHousehold.mockResolvedValue({ ok: true, household: withMembers(ana(), sam()) });
    const { onOpenProfile } = renderHouse();

    await openRow("Ana Lopez (You)");

    expect(await screen.findByText("You haven’t picked any preferred chores yet.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Set preferences" }));
    expect(onOpenProfile).toHaveBeenCalledOnce();
  });
});

describe("A housemate's dropdown", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  });

  it("shows when they joined, on the phone's calendar, and their name but never their email", async () => {
    getCurrentHousehold.mockResolvedValue({
      ok: true,
      household: withMembers(ana(), { ...sam(), joinedAt: "2026-10-17T15:00:00.000Z" }),
    });
    renderHouse();

    await openRow("Sam Ito");

    expect(await screen.findByText("Oct 17, 2026")).toBeInTheDocument();
    expect(joinedDate("2026-11-19T15:00:00.000Z")).toBe("Nov 19, 2026");
    expect(screen.queryByText(/@/)).not.toBeInTheDocument();
  });

  it("sorts preferred chores by their labels", () => {
    expect(preferredChoreLabels(["trash", "cooking", "bathroom"])).toEqual(["Bathroom", "Cooking", "Trash & recycling"]);
  });

  it("shows how many of their chores due this week are done, counting only theirs", async () => {
    listChores.mockResolvedValue({
      ok: true,
      chores: [
        chore("theirs done", "u-sam", "2026-10-27", "2026-10-27T15:00:00.000Z"),
        chore("theirs late", "u-sam", "2026-10-26", "2026-10-28T15:00:00.000Z"),
        chore("theirs open", "u-sam", "2026-10-30"),
        chore("theirs next week", "u-sam", "2026-11-03"),
        chore("someone else's", "u-ana", "2026-10-29"),
      ],
    });
    renderHouse();

    await openRow("Sam Ito");

    expect(await screen.findByRole("progressbar", { name: "2 of 3 chores done, 1 late" })).toBeInTheDocument();
    expect(screen.getByText("2 of 3 chores done, 1 late")).toBeInTheDocument();
    expect(listChores).toHaveBeenCalledWith("2026-10-26");
  });

  it("loads chores only once a dropdown is open", async () => {
    renderHouse();
    await screen.findByRole("button", { name: "Sam Ito" });

    expect(listChores).not.toHaveBeenCalled();
  });

  it('says "No chores due", without a bar, when nothing of theirs is due this week', async () => {
    listChores.mockResolvedValue({ ok: true, chores: [chore("someone else's", "u-ana", "2026-10-29")] });
    renderHouse();

    await openRow("Sam Ito");

    expect(await screen.findByText("No chores due")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(weekSummary({ done: 1, total: 2, late: 0 })).toBe("1 of 2 chores done");
  });

  it("offers Retry when their chores can't be loaded", async () => {
    listChores.mockResolvedValueOnce({ ok: false, code: "NETWORK_ERROR" });
    renderHouse();

    await openRow("Sam Ito");

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn’t load this week’s chores. Please try again.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No chores due")).toBeInTheDocument();
  });
});

describe("The House tab's household manager card", { tags: ["SCRUM-62"] }, () => {
  it("AC9: with no manager, anyone can become it, and the house refreshes", async () => {
    becomeManager.mockResolvedValue({ ok: true, election: {} });
    const { onHouseholdChange } = renderHouse(election(null));
    const card = await managerCard();
    const now = election("u-ana");
    getCurrentHousehold.mockResolvedValue({ ok: true, household: now });

    await userEvent.click(within(card).getByRole("button", { name: "Become household manager" }));

    expect(becomeManager).toHaveBeenCalledTimes(1);
    expect(await managerCard()).toHaveTextContent("Ana Lopez");
    expect(onHouseholdChange).toHaveBeenCalledWith(now);
  });

  it("AC3: the housemate with the most votes is told so on the card", async () => {
    renderHouse(election(null, ["u-ana"]));

    const card = await managerCard();
    expect(card).toHaveTextContent("You have the most votes");
    expect(card).toHaveTextContent("Your housemates voted for you. Do you want to manage Maple St House's chores?");
  });

  it("AC4: with a manager, a housemate with more votes is invited to take over", async () => {
    renderHouse(election("u-sam", ["u-ana"]));

    const card = await managerCard();
    expect(card).toHaveTextContent("Sam Ito");
    expect(within(card).getByRole("button", { name: "Become household manager" })).toBeInTheDocument();
  });

  it("AC12: only the household manager can step down", async () => {
    stepDown.mockResolvedValue({ ok: true, election: {} });
    renderHouse(election("u-ana"));

    await userEvent.click(within(await managerCard()).getByRole("button", { name: "Step down" }));

    expect(stepDown).toHaveBeenCalledTimes(1);
  });

  it("AC12: a housemate who isn't the manager can't step down", async () => {
    renderHouse(election("u-sam"));

    expect(within(await managerCard()).queryByRole("button", { name: "Step down" })).not.toBeInTheDocument();
  });

  it('AC15: a role change that fails says "Something went wrong. Please try again."', async () => {
    becomeManager.mockResolvedValue({ ok: false, code: "NETWORK_ERROR" });
    renderHouse(election(null));

    await userEvent.click(within(await managerCard()).getByRole("button", { name: "Become household manager" }));

    expect(await screen.findByText("Something went wrong. Please try again.")).toBeInTheDocument();
  });

  it("when someone else became manager first, it shows who, without an error", async () => {
    becomeManager.mockResolvedValue({ ok: false, code: "MANAGER_ROLE_UNAVAILABLE" });
    renderHouse(election(null));
    const card = await managerCard();
    getCurrentHousehold.mockResolvedValue({ ok: true, household: election("u-sam") });

    await userEvent.click(within(card).getByRole("button", { name: "Become household manager" }));

    expect(await managerCard()).toHaveTextContent("Sam Ito");
    expect(screen.queryByText("Something went wrong. Please try again.")).not.toBeInTheDocument();
  });
});

describe("The House tab in each management style", { tags: ["SCRUM-105"] }, () => {
  it("AC2: in Owner manages, the card shows the owner, with no buttons", async () => {
    const owned: Household = {
      ...household,
      managementStyle: "owner",
      managerId: "u-sam",
      members: [{ ...member("u-sam", "Sam Ito"), role: "owner" }, member("u-ana", "Ana Lopez")],
    };
    renderHouse(owned);

    const card = await managerCard();
    expect(card).toHaveTextContent("Sam Ito");
    expect(within(card).queryByRole("button")).not.toBeInTheDocument();
  });

  it("AC4: in No manager, there's no manager card", async () => {
    renderHouse({ ...household, managementStyle: "none" });

    await screen.findByRole("list");
    expect(screen.queryByRole("region", { name: "Household manager" })).not.toBeInTheDocument();
  });
});
