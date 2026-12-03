// ChooseHousehold, CreateHousehold, JoinHousehold and HouseholdCreated (SCRUM-4 and SCRUM-32).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Household } from "../api/households.ts";
import ChooseHousehold from "./ChooseHousehold.tsx";
import CreateHousehold from "./CreateHousehold.tsx";
import HouseholdCreated from "./HouseholdCreated.tsx";
import JoinHousehold from "./JoinHousehold.tsx";

const { createHousehold, joinHousehold } = vi.hoisted(() => ({
  createHousehold: vi.fn(),
  joinHousehold: vi.fn(),
}));
vi.mock("../api/households.ts", () => ({ createHousehold, joinHousehold }));

const household: Household = {
  id: "h1",
  name: "Maple St House",
  inviteCode: "K7Q2MXAB",
  assignmentMethod: null,
  managementStyle: "none",
  managerId: null,
  invitedUserIds: [],
  createdAt: "2026-10-17T00:00:00.000Z",
  role: "owner",
  members: [
    { userId: "u-ana", name: "Ana Lopez", role: "owner", joinedAt: "2026-10-17T00:00:00.000Z", choreTypes: [] },
    { userId: "u-ben", name: "Ben Ito", role: "member", joinedAt: "2026-10-17T00:01:00.000Z", choreTypes: [] },
  ],
};

beforeEach(() => {
  createHousehold.mockReset();
  joinHousehold.mockReset();
});

describe("ChooseHousehold", () => {
  it("offers Create and Join", async () => {
    const onCreate = vi.fn();
    const onJoin = vi.fn();
    render(<ChooseHousehold onCreate={onCreate} onJoin={onJoin} />);

    await userEvent.click(screen.getByRole("button", { name: "Create a household" }));
    await userEvent.click(screen.getByRole("button", { name: "Join with a code" }));

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onJoin).toHaveBeenCalledTimes(1);
  });
});

describe("CreateHousehold", () => {
  async function submit(name: string, style: string | null = "Elect a manager") {
    if (name) await userEvent.type(screen.getByLabelText("Household Name"), name);
    if (style) await userEvent.click(screen.getByRole("radio", { name: style }));
    await userEvent.click(screen.getByRole("button", { name: "Create a household" }));
  }

  it("asks for a name before calling the server", async () => {
    render(<CreateHousehold onCreated={() => {}} onBack={() => {}} />);

    await submit("   ");

    expect(screen.getByLabelText("Household Name")).toHaveAccessibleDescription("Please enter a household name.");
    expect(createHousehold).not.toHaveBeenCalled();
  });

  it("rejects a name over 60 characters", async () => {
    render(<CreateHousehold onCreated={() => {}} onBack={() => {}} />);

    await submit("x".repeat(61));

    expect(screen.getByLabelText("Household Name")).toHaveAccessibleDescription(
      "That name is too long. Use 60 characters or fewer.",
    );
  });

  it("creates the household with the trimmed name and hands it on", async () => {
    createHousehold.mockResolvedValue({ ok: true, household });
    const onCreated = vi.fn();
    render(<CreateHousehold onCreated={onCreated} onBack={() => {}} />);

    await submit("  Maple St House ");

    expect(createHousehold).toHaveBeenCalledWith("Maple St House", "election");
    expect(onCreated).toHaveBeenCalledWith(household);
  });

  it("explains when the user is already in a household", async () => {
    createHousehold.mockResolvedValue({ ok: false, code: "ALREADY_IN_HOUSEHOLD" });
    render(<CreateHousehold onCreated={() => {}} onBack={() => {}} />);

    await submit("Maple St House");

    expect(screen.getByRole("alert")).toHaveTextContent("You're already in a household");
  });

  it("AC1: asks who manages chores, with nothing chosen, and the whole option selects it", { tags: ["SCRUM-105"] }, async () => {
    render(<CreateHousehold onCreated={() => {}} onBack={() => {}} />);

    const group = screen.getByRole("radiogroup", { name: "Who manages chores" });
    const options = screen.getAllByRole("radio");
    expect(options.map((o) => o.getAttribute("aria-label"))).toEqual(["Owner manages", "Elect a manager", "No manager"]);
    expect(options.every((o) => o.getAttribute("aria-checked") === "false")).toBe(true);
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "No manager" })).toHaveAccessibleDescription("Anyone can edit and reassign any chore.");
    expect(screen.getByText("You can change this later on your profile.")).toBeInTheDocument();

    // Tapping the description, not just the name, picks it.
    await userEvent.click(screen.getByText("Only the household owner edits and reassigns chores."));
    expect(screen.getByRole("radio", { name: "Owner manages" })).toHaveAttribute("aria-checked", "true");
  });

  it("AC13: asks to choose who manages chores before calling the server", { tags: ["SCRUM-105"] }, async () => {
    render(<CreateHousehold onCreated={() => {}} onBack={() => {}} />);

    await submit("Maple St House", null);

    expect(screen.getByText("Choose who manages chores.")).toBeInTheDocument();
    expect(createHousehold).not.toHaveBeenCalled();
  });

  it("sends the chosen style", async () => {
    createHousehold.mockResolvedValue({ ok: true, household });
    render(<CreateHousehold onCreated={() => {}} onBack={() => {}} />);

    await submit("Maple St House", "No manager");

    expect(createHousehold).toHaveBeenCalledWith("Maple St House", "none");
  });

  it("goes Back", async () => {
    const onBack = vi.fn();
    render(<CreateHousehold onCreated={() => {}} onBack={onBack} />);

    await userEvent.click(screen.getByRole("button", { name: "Back" }));

    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe("JoinHousehold", () => {
  async function join(code: string) {
    if (code) await userEvent.type(screen.getByLabelText("Invite code"), code);
    await userEvent.click(screen.getByRole("button", { name: "Join" }));
  }


  it("sends the code as typed (the server tidies it) and hands the household on", async () => {
    joinHousehold.mockResolvedValue({ ok: true, household });
    const onJoined = vi.fn();
    render(<JoinHousehold onJoined={onJoined} onBack={() => {}} />);

    await join("k7q2-mxab");

    expect(joinHousehold).toHaveBeenCalledWith("k7q2-mxab");
    expect(onJoined).toHaveBeenCalledWith(household);
  });

  it("explains that someone already in a household can't join another", async () => {
    joinHousehold.mockResolvedValue({ ok: false, code: "ALREADY_IN_HOUSEHOLD" });
    render(<JoinHousehold onJoined={() => {}} onBack={() => {}} />);

    await join("ZZZZZZZZ");

    expect(screen.getByLabelText("Invite code")).toHaveAccessibleDescription("You're already in a different household.");
  });

  describe("acceptance criteria", { tags: ["SCRUM-32"] }, () => {
    it('AC5: says "Enter an invite code." when the code is empty', async () => {
      render(<JoinHousehold onJoined={() => {}} onBack={() => {}} />);

      await join("");

      expect(screen.getByLabelText("Invite code")).toHaveAccessibleDescription("Enter an invite code.");
      expect(joinHousehold).not.toHaveBeenCalled();
    });

    it("AC6: says it couldn't find a household when the code matches none", async () => {
      joinHousehold.mockResolvedValue({ ok: false, code: "INVITE_CODE_NOT_FOUND" });
      render(<JoinHousehold onJoined={() => {}} onBack={() => {}} />);

      await join("ZZZZZZZZ");

      expect(screen.getByLabelText("Invite code")).toHaveAccessibleDescription(
        "We couldn't find a household with that code. Check with your housemate and try again.",
      );
    });

    it.each([
      ["a server error", { ok: false, code: "INTERNAL_ERROR" }],
      ["no connection", { ok: false, code: "NETWORK_ERROR" }],
    ])('AC7: says "Something went wrong. Please try again." for %s', async (_label, result) => {
      joinHousehold.mockResolvedValue(result);
      render(<JoinHousehold onJoined={() => {}} onBack={() => {}} />);

      await join("ZZZZZZZZ");

      expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
    });
  });
});

describe("HouseholdCreated", () => {
  it("shows the household, its invite code and its members", () => {
    render(<HouseholdCreated household={household} userId="u-ana" onContinue={() => {}} />);

    expect(screen.getByRole("heading", { name: "Household Created!" })).toBeInTheDocument();
    expect(screen.getByText(/Maple St House is ready/)).toBeInTheDocument();
    expect(screen.getByText("K7Q2MXAB")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Members (2)" })).toBeInTheDocument();
    const rows = screen.getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("YouOwner");
    expect(rows[1]).toHaveTextContent("Ben Ito");
    expect(rows[1]).not.toHaveTextContent("Owner");
  });

  it("copies the invite code and confirms it", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    render(<HouseholdCreated household={household} userId="u-ana" onContinue={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Copy code" }));

    expect(writeText).toHaveBeenCalledWith("K7Q2MXAB");
    expect(screen.getByRole("button", { name: "Copied!" })).toBeInTheDocument();
  });

  it("explains how to copy by hand when the clipboard isn't available", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    render(<HouseholdCreated household={household} userId="u-ana" onContinue={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Copy code" }));

    expect(screen.getByRole("status")).toHaveTextContent("Couldn't copy automatically");
  });

  it("goes to the household", async () => {
    const onContinue = vi.fn();
    render(<HouseholdCreated household={household} userId="u-ana" onContinue={onContinue} />);

    await userEvent.click(screen.getByRole("button", { name: "Go to household" }));

    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
