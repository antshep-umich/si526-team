// SCRUM-62 on the profile: the invitation or your role, "Your vote" (the folded ballot) and
// "Open to nomination".
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ManagerElection } from "../api/managerElection.ts";
import { POLL_INTERVAL_MS } from "../usePolling.ts";
import ManagerNominationSection, { NOMINATION_FAILED } from "./ManagerNominationSection.tsx";

const { getManagerElection, setOpenToNomination, voteForManager, becomeManager, stepDown, getCurrentHousehold } = vi.hoisted(
  () => ({
    getManagerElection: vi.fn(),
    setOpenToNomination: vi.fn(),
    voteForManager: vi.fn(),
    becomeManager: vi.fn(),
    stepDown: vi.fn(),
    getCurrentHousehold: vi.fn(),
  }),
);
vi.mock("../api/managerElection.ts", () => ({ getManagerElection, setOpenToNomination, voteForManager, becomeManager, stepDown }));
vi.mock("../api/households.ts", () => ({ getCurrentHousehold }));

const election: ManagerElection = {
  managementStyle: "election",
  managerId: null,
  invitedUserIds: [],
  openToNomination: true,
  myVote: null,
  nominees: [
    { userId: "u-sarah", name: "Sarah Cameron", votes: 1 },
    { userId: "u-ben", name: "Ben Ito", votes: 0 },
    { userId: "u-cleo", name: "Cleo Park", votes: 2 },
  ],
};
const ready = (e: ManagerElection) => ({ ok: true, election: e });

const yourVote = () => screen.findByRole("button", { name: /^Your vote/ });
const openList = async () => userEvent.click(await yourVote());
const onHouseholdChange = vi.fn();
const renderSection = () =>
  render(<ManagerNominationSection userId="u-sarah" householdName="Maple St House" onHouseholdChange={onHouseholdChange} />);
const list = () => screen.getByRole("radiogroup", { name: "Housemates open to nomination" });
const toggle = () => screen.getByRole("switch", { name: "Open to nomination" });

beforeEach(() => {
  vi.resetAllMocks();
  getManagerElection.mockResolvedValue(ready(election));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Nominate household manager", { tags: ["SCRUM-62"] }, () => {
  it("AC1: opens a list of the housemates open to nomination, without you", async () => {
    renderSection();

    await openList();

    const options = within(list()).getAllByRole("radio");
    expect(options.map((o) => o.getAttribute("aria-label"))).toEqual(["Ben Ito", "Cleo Park"]);
    expect(within(list()).getByRole("radio", { name: "Cleo Park" })).toHaveAccessibleDescription("2 votes");
    expect(options.every((o) => o.getAttribute("aria-checked") === "false")).toBe(true);
  });

  it("AC1: selecting a housemate saves the vote, and it can be changed", async () => {
    voteForManager.mockResolvedValueOnce(ready({ ...election, myVote: "u-ben", nominees: [election.nominees[0]!, { ...election.nominees[1]!, votes: 1 }, election.nominees[2]!] }));
    renderSection();
    await openList();

    await userEvent.click(within(list()).getByRole("radio", { name: "Ben Ito" }));

    expect(voteForManager).toHaveBeenCalledWith("u-ben");
    expect(within(list()).getByRole("radio", { name: "Ben Ito" })).toHaveAttribute("aria-checked", "true");
    expect(within(list()).getByRole("radio", { name: "Ben Ito" })).toHaveAccessibleDescription("1 vote");

    voteForManager.mockResolvedValueOnce(ready({ ...election, myVote: "u-cleo" }));
    await userEvent.click(within(list()).getByRole("radio", { name: "Cleo Park" }));

    expect(voteForManager).toHaveBeenLastCalledWith("u-cleo");
    expect(within(list()).getByRole("radio", { name: "Cleo Park" })).toHaveAttribute("aria-checked", "true");
    expect(within(list()).getByRole("radio", { name: "Ben Ito" })).toHaveAttribute("aria-checked", "false");
  });

  it("AC1: vote counts update without a manual refresh", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderSection();
    await openList();
    getManagerElection.mockResolvedValue(ready({ ...election, nominees: [election.nominees[0]!, { ...election.nominees[1]!, votes: 3 }] }));

    await act(() => vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS));

    expect(within(list()).getByRole("radio", { name: "Ben Ito" })).toHaveAccessibleDescription("3 votes");
    expect(within(list()).queryByRole("radio", { name: "Cleo Park" })).not.toBeInTheDocument();
  });

  it("AC2: turning off Open to nomination saves it, and housemates' lists drop you", async () => {
    setOpenToNomination.mockResolvedValue(ready({ ...election, openToNomination: false, nominees: election.nominees.slice(1) }));
    renderSection();

    expect(await screen.findByRole("switch", { name: "Open to nomination" })).toHaveAttribute("aria-checked", "true");
    expect(toggle()).toHaveAccessibleDescription("Housemates can vote for you. You have 1 vote.");
    await userEvent.click(toggle());

    expect(setOpenToNomination).toHaveBeenCalledWith(false);
    expect(toggle()).toHaveAttribute("aria-checked", "false");
    expect(toggle()).toHaveAccessibleDescription("Housemates can't vote for you.");
  });

  it("AC2: turning it back on", async () => {
    getManagerElection.mockResolvedValue(ready({ ...election, openToNomination: false }));
    setOpenToNomination.mockResolvedValue(ready(election));
    renderSection();

    await userEvent.click(await screen.findByRole("switch", { name: "Open to nomination" }));

    expect(setOpenToNomination).toHaveBeenCalledWith(true);
    expect(toggle()).toHaveAttribute("aria-checked", "true");
  });

  it("AC15: a vote that fails to save shows \"Something went wrong. Please try again.\"", async () => {
    voteForManager.mockResolvedValue({ ok: false, code: "NOMINEE_NOT_AVAILABLE" });
    getManagerElection
      .mockResolvedValueOnce(ready(election))
      .mockResolvedValueOnce(ready({ ...election, nominees: [election.nominees[0]!, election.nominees[2]!] }));
    renderSection();
    await openList();

    await userEvent.click(within(list()).getByRole("radio", { name: "Ben Ito" }));

    expect(screen.getByRole("alert")).toHaveTextContent(NOMINATION_FAILED);
    // Ben had opted out meanwhile: the list shows that now.
    expect(within(list()).queryByRole("radio", { name: "Ben Ito" })).not.toBeInTheDocument();
  });

  it("AC15: a setting that fails to save keeps the old one and says so", async () => {
    setOpenToNomination.mockResolvedValue({ ok: false, code: "NETWORK_ERROR" });
    renderSection();

    await userEvent.click(await screen.findByRole("switch", { name: "Open to nomination" }));

    expect(screen.getByRole("alert")).toHaveTextContent(NOMINATION_FAILED);
    expect(toggle()).toHaveAttribute("aria-checked", "true");
  });
});

describe("Nominations, other states", () => {
  it("says when nobody else is open to nomination", async () => {
    getManagerElection.mockResolvedValue(ready({ ...election, nominees: [election.nominees[0]!] }));
    renderSection();

    await openList();

    expect(screen.getByText("No housemates are open to nomination yet.")).toBeInTheDocument();
  });

  it("offers Try again when nominations can't load", async () => {
    getManagerElection.mockResolvedValueOnce({ ok: false, code: "NETWORK_ERROR" });
    renderSection();

    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("switch", { name: "Open to nomination" })).toBeInTheDocument();
  });
});

describe("Your role in the election", { tags: ["SCRUM-62"] }, () => {
  it("AC3: the housemate with the most votes is invited, with no Decline: turning nomination off says no", async () => {
    getManagerElection.mockResolvedValue(ready({ ...election, invitedUserIds: ["u-sarah"] }));
    renderSection();

    expect(await screen.findByText("You have the most votes")).toBeInTheDocument();
    expect(screen.getByText("Your housemates voted for you. Do you want to manage Maple St House's chores?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Become household manager" })).toBeInTheDocument();
    expect(screen.getByText("Not interested? Turn off Open to nomination below.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Decline" })).not.toBeInTheDocument();
  });

  it("AC9: with no manager, everyone can become household manager here too", async () => {
    renderSection();
    expect(await screen.findByRole("button", { name: "Become household manager" })).toBeInTheDocument();
    expect(screen.getByText("No Household Manager assigned")).toBeInTheDocument();
  });

  it("AC6: becoming household manager saves it and refreshes the household", async () => {
    const household = { id: "h1" };
    becomeManager.mockResolvedValue(ready({ ...election, managerId: "u-sarah" }));
    getCurrentHousehold.mockResolvedValue({ ok: true, household });
    renderSection();

    await userEvent.click(await screen.findByRole("button", { name: "Become household manager" }));

    expect(becomeManager).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("button", { name: "Step down" })).toBeInTheDocument();
    expect(onHouseholdChange).toHaveBeenCalledWith(household);
  });

  it("the manager sees that they are, with the chip, and no invitation", async () => {
    getManagerElection.mockResolvedValue(ready({ ...election, managerId: "u-sarah" }));
    renderSection();

    expect(await screen.findByRole("button", { name: "Step down" })).toBeInTheDocument();
    expect(screen.getByText("Household manager", { selector: "span" })).toBeInTheDocument();
    // Step down takes the place of Open to nomination, after the ballot.
    expect(screen.queryByRole("switch", { name: "Open to nomination" })).not.toBeInTheDocument();
    const row = screen.getByRole("button", { name: /^Your vote/ });
    expect(row.compareDocumentPosition(screen.getByRole("button", { name: "Step down" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Become household manager" })).not.toBeInTheDocument();
  });

  it("AC12: the manager steps down here, on their profile, and the household refreshes", async () => {
    const household = { id: "h1" };
    getManagerElection.mockResolvedValue(ready({ ...election, managerId: "u-sarah" }));
    stepDown.mockResolvedValue(ready({ ...election, managerId: null }));
    getCurrentHousehold.mockResolvedValue({ ok: true, household });
    renderSection();

    await userEvent.click(await screen.findByRole("button", { name: "Step down" }));

    expect(stepDown).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("No Household Manager assigned")).toBeInTheDocument();
    expect(onHouseholdChange).toHaveBeenCalledWith(household);
  });

  it("AC12: only the manager has Step down; everyone else has Open to nomination", async () => {
    getManagerElection.mockResolvedValue(ready({ ...election, managerId: "u-cleo" }));
    renderSection();

    await yourVote();
    expect(screen.queryByRole("button", { name: "Step down" })).not.toBeInTheDocument();
    expect(toggle()).toBeInTheDocument();
  });

  it("with someone else managing and no invitation, there's nothing to accept", async () => {
    getManagerElection.mockResolvedValue(ready({ ...election, managerId: "u-cleo" }));
    renderSection();

    await yourVote();
    expect(screen.queryByRole("button", { name: "Become household manager" })).not.toBeInTheDocument();
  });

  it("AC15: a role change that fails says \"Something went wrong. Please try again.\"", async () => {
    becomeManager.mockResolvedValue({ ok: false, code: "NETWORK_ERROR" });
    renderSection();

    await userEvent.click(await screen.findByRole("button", { name: "Become household manager" }));

    expect(screen.getByRole("alert")).toHaveTextContent(NOMINATION_FAILED);
  });
});

describe("The folded ballot", () => {
  it("shows who you voted for, or that you haven't, and opens the list", async () => {
    getManagerElection.mockResolvedValue(ready({ ...election, myVote: "u-cleo" }));
    renderSection();

    const row = await yourVote();
    expect(row).toHaveTextContent("Your voteCleo Park");
    expect(row).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(within(list()).getByRole("radio", { name: "Cleo Park" })).toHaveAttribute("aria-checked", "true");
  });

  it("says No vote yet before you vote", async () => {
    renderSection();
    expect(await yourVote()).toHaveTextContent("Your voteNo vote yet");
  });

  it("puts Open to nomination after the ballot", async () => {
    renderSection();
    const row = await yourVote();
    expect(row.compareDocumentPosition(toggle()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
