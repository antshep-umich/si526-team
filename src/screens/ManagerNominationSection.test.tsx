// SCRUM-62 on the profile: "Open to nomination" and "Nominate household manager".
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ManagerElection } from "../api/managerElection.ts";
import { POLL_INTERVAL_MS } from "../usePolling.ts";
import ManagerNominationSection, { NOMINATION_FAILED } from "./ManagerNominationSection.tsx";

const { getManagerElection, setOpenToNomination, voteForManager } = vi.hoisted(() => ({
  getManagerElection: vi.fn(),
  setOpenToNomination: vi.fn(),
  voteForManager: vi.fn(),
}));
vi.mock("../api/managerElection.ts", () => ({ getManagerElection, setOpenToNomination, voteForManager }));

const election: ManagerElection = {
  openToNomination: true,
  myVote: null,
  nominees: [
    { userId: "u-sarah", name: "Sarah Cameron", votes: 1 },
    { userId: "u-ben", name: "Ben Ito", votes: 0 },
    { userId: "u-cleo", name: "Cleo Park", votes: 2 },
  ],
};
const ready = (e: ManagerElection) => ({ ok: true, election: e });

const openList = async () => userEvent.click(await screen.findByRole("button", { name: "Nominate household manager" }));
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
    render(<ManagerNominationSection userId="u-sarah" />);

    await openList();

    const options = within(list()).getAllByRole("radio");
    expect(options.map((o) => o.getAttribute("aria-label"))).toEqual(["Ben Ito", "Cleo Park"]);
    expect(within(list()).getByRole("radio", { name: "Cleo Park" })).toHaveAccessibleDescription("2 votes");
    expect(options.every((o) => o.getAttribute("aria-checked") === "false")).toBe(true);
  });

  it("AC1: selecting a housemate saves the vote, and it can be changed", async () => {
    voteForManager.mockResolvedValueOnce(ready({ ...election, myVote: "u-ben", nominees: [election.nominees[0]!, { ...election.nominees[1]!, votes: 1 }, election.nominees[2]!] }));
    render(<ManagerNominationSection userId="u-sarah" />);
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
    render(<ManagerNominationSection userId="u-sarah" />);
    await openList();
    getManagerElection.mockResolvedValue(ready({ ...election, nominees: [election.nominees[0]!, { ...election.nominees[1]!, votes: 3 }] }));

    await act(() => vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS));

    expect(within(list()).getByRole("radio", { name: "Ben Ito" })).toHaveAccessibleDescription("3 votes");
    expect(within(list()).queryByRole("radio", { name: "Cleo Park" })).not.toBeInTheDocument();
  });

  it("AC2: turning off Open to nomination saves it, and housemates' lists drop you", async () => {
    setOpenToNomination.mockResolvedValue(ready({ ...election, openToNomination: false, nominees: election.nominees.slice(1) }));
    render(<ManagerNominationSection userId="u-sarah" />);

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
    render(<ManagerNominationSection userId="u-sarah" />);

    await userEvent.click(await screen.findByRole("switch", { name: "Open to nomination" }));

    expect(setOpenToNomination).toHaveBeenCalledWith(true);
    expect(toggle()).toHaveAttribute("aria-checked", "true");
  });

  it("AC15: a vote that fails to save shows \"Something went wrong. Please try again.\"", async () => {
    voteForManager.mockResolvedValue({ ok: false, code: "NOMINEE_NOT_AVAILABLE" });
    getManagerElection
      .mockResolvedValueOnce(ready(election))
      .mockResolvedValueOnce(ready({ ...election, nominees: [election.nominees[0]!, election.nominees[2]!] }));
    render(<ManagerNominationSection userId="u-sarah" />);
    await openList();

    await userEvent.click(within(list()).getByRole("radio", { name: "Ben Ito" }));

    expect(screen.getByRole("alert")).toHaveTextContent(NOMINATION_FAILED);
    // Ben had opted out meanwhile: the list shows that now.
    expect(within(list()).queryByRole("radio", { name: "Ben Ito" })).not.toBeInTheDocument();
  });

  it("AC15: a setting that fails to save keeps the old one and says so", async () => {
    setOpenToNomination.mockResolvedValue({ ok: false, code: "NETWORK_ERROR" });
    render(<ManagerNominationSection userId="u-sarah" />);

    await userEvent.click(await screen.findByRole("switch", { name: "Open to nomination" }));

    expect(screen.getByRole("alert")).toHaveTextContent(NOMINATION_FAILED);
    expect(toggle()).toHaveAttribute("aria-checked", "true");
  });
});

describe("Nominations, other states", () => {
  it("says when nobody else is open to nomination", async () => {
    getManagerElection.mockResolvedValue(ready({ ...election, nominees: [election.nominees[0]!] }));
    render(<ManagerNominationSection userId="u-sarah" />);

    await openList();

    expect(screen.getByText("No housemates are open to nomination yet.")).toBeInTheDocument();
  });

  it("offers Try again when nominations can't load", async () => {
    getManagerElection.mockResolvedValueOnce({ ok: false, code: "NETWORK_ERROR" });
    render(<ManagerNominationSection userId="u-sarah" />);

    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("switch", { name: "Open to nomination" })).toBeInTheDocument();
  });
});
