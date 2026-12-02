// User profile page (SCRUM-72).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Household } from "../api/households.ts";
import Profile, { NOT_SAVED } from "./Profile.tsx";

const {
  useSession,
  updateUser,
  getChorePreferences,
  saveChorePreferences,
  saveAssignmentMethod,
  getCurrentHousehold,
  leaveHousehold,
  saveManagementStyle,
  showToast,
} = vi.hoisted(() => ({
    saveManagementStyle: vi.fn(),
    useSession: vi.fn(),
    updateUser: vi.fn(),
    getChorePreferences: vi.fn(),
    saveChorePreferences: vi.fn(),
    saveAssignmentMethod: vi.fn(),
    getCurrentHousehold: vi.fn(),
    leaveHousehold: vi.fn(),
    showToast: vi.fn(),
  }));
vi.mock("../auth.ts", () => ({ authClient: { useSession, updateUser } }));
vi.mock("../api/preferences.ts", () => ({ getChorePreferences, saveChorePreferences, saveAssignmentMethod }));
vi.mock("../api/households.ts", () => ({ getCurrentHousehold, leaveHousehold, saveManagementStyle }));
vi.mock("../components/Toast.tsx", () => ({ useToast: () => showToast }));
// SCRUM-62's section has its own tests (ManagerNominationSection.test.tsx).
vi.mock("./ManagerNominationSection.tsx", () => ({ default: () => <p>The household manager election</p> }));

const household: Household = {
  id: "h1",
  name: "Maple St House",
  inviteCode: "K7Q2MXAB",
  createdAt: "2026-10-17T00:00:00.000Z",
  role: "owner",
  assignmentMethod: null,
  // Sarah owns the household and manages its chores.
  managementStyle: "owner",
  managerId: "u-sarah",
  invitedUserIds: [],
  members: [
    { userId: "u-sarah", name: "Sarah Cameron", role: "owner", joinedAt: "2026-10-17T00:00:00.000Z", choreTypes: [] },
  ],
};

const saved = { choreTypes: ["dishes"], weeklyWorkload: "medium" };

function renderProfile(overrides: Partial<Household> = {}) {
  const onHouseholdChange = vi.fn();
  const onLeft = vi.fn();
  render(<Profile household={{ ...household, ...overrides }} onHouseholdChange={onHouseholdChange} onLeft={onLeft} />);
  return { onHouseholdChange, onLeft };
}

const section = (name: string) => screen.getByRole("region", { name });
const chore = (name: string) => within(section("Set chore preferences")).getByRole("button", { name });
const method = (name: string) => screen.getByRole("radio", { name });

beforeEach(() => {
  vi.resetAllMocks();
  useSession.mockReturnValue({ data: { user: { id: "u-sarah", name: "Sarah Cameron", email: "sarah.cameron@gmail.com" } } });
  getChorePreferences.mockResolvedValue({ ok: true, preferences: saved });
});

describe("Profile information", { tags: ["SCRUM-72"] }, () => {
  it("AC1: shows the user's name and email", () => {
    renderProfile();
    const info = section("Profile Information");

    expect(within(info).getByText("Sarah Cameron", { selector: "dd" })).toBeInTheDocument();
    expect(within(info).getByText("sarah.cameron@gmail.com")).toBeInTheDocument();
  });

  it("AC2, AC7: edits the name, saves it and says \"Profile updated successfully.\"", async () => {
    updateUser.mockResolvedValue({ data: { status: true }, error: null });
    getCurrentHousehold.mockResolvedValue({ ok: true, household });
    const { onHouseholdChange } = renderProfile();

    await userEvent.click(screen.getByRole("button", { name: "Edit Profile" }));
    const field = screen.getByLabelText("Name");
    expect(field).toHaveValue("Sarah Cameron");
    await userEvent.clear(field);
    await userEvent.type(field, "  Sarah C.  ");
    await userEvent.click(within(section("Profile Information")).getByRole("button", { name: "Save" }));

    expect(updateUser).toHaveBeenCalledWith({ name: "Sarah C." });
    expect(showToast).toHaveBeenCalledWith("Profile updated successfully.");
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
    expect(onHouseholdChange).toHaveBeenCalledWith(household);
  });

  it("AC8, AC15: Cancel discards the edit and keeps the saved name", async () => {
    renderProfile();

    await userEvent.click(screen.getByRole("button", { name: "Edit Profile" }));
    await userEvent.clear(screen.getByLabelText("Name"));
    await userEvent.type(screen.getByLabelText("Name"), "Someone Else");
    await userEvent.click(within(section("Profile Information")).getByRole("button", { name: "Cancel" }));

    expect(updateUser).not.toHaveBeenCalled();
    expect(screen.getByText("Sarah Cameron", { selector: "dd" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edit Profile" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Sarah Cameron");
  });

  it("AC13: a blank name shows \"Name is required.\" and isn't saved", async () => {
    renderProfile();

    await userEvent.click(screen.getByRole("button", { name: "Edit Profile" }));
    await userEvent.clear(screen.getByLabelText("Name"));
    await userEvent.type(screen.getByLabelText("Name"), "   ");
    await userEvent.click(within(section("Profile Information")).getByRole("button", { name: "Save" }));

    expect(screen.getByText("Name is required.")).toBeInTheDocument();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("shows the story's message when the name can't be saved", async () => {
    updateUser.mockResolvedValue({ data: null, error: { code: "INTERNAL", message: "" } });
    renderProfile();

    await userEvent.click(screen.getByRole("button", { name: "Edit Profile" }));
    await userEvent.click(within(section("Profile Information")).getByRole("button", { name: "Save" }));

    expect(screen.getByRole("alert")).toHaveTextContent(NOT_SAVED);
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe("Set chore preferences", { tags: ["SCRUM-72"] }, () => {
  it("AC3, AC6, AC9: shows the chore choices and workload, with the saved ones selected", async () => {
    renderProfile();

    expect(await screen.findByRole("button", { name: "Dishes", pressed: true })).toBeInTheDocument();
    for (const name of ["Laundry", "Vacuuming", "Trash & recycling", "Bathroom", "Yard Work", "Cooking", "Mopping"]) {
      expect(chore(name)).toHaveAttribute("aria-pressed", "false");
    }
    expect(screen.getByRole("combobox", { name: "Weekly workload" })).toHaveTextContent("Medium (3-4 chores)");
  });

  it("AC5, AC10: saves the selected preferences and confirms", async () => {
    saveChorePreferences.mockResolvedValue({
      ok: true,
      preferences: { choreTypes: ["dishes", "laundry"], weeklyWorkload: "light" },
    });
    renderProfile();

    await userEvent.click(await screen.findByRole("button", { name: "Laundry" }));
    await userEvent.click(screen.getByRole("combobox", { name: "Weekly workload" }));
    await userEvent.click(screen.getByRole("option", { name: "Light (1-2 chores)" }));
    await userEvent.click(within(section("Set chore preferences")).getByRole("button", { name: "Save" }));

    expect(saveChorePreferences).toHaveBeenCalledWith({ choreTypes: ["dishes", "laundry"], weeklyWorkload: "light" });
    expect(showToast).toHaveBeenCalledWith("Chore preferences saved.");
    expect(chore("Laundry")).toHaveAttribute("aria-pressed", "true");
  });

  it("AC14: a failed save says \"Changes not saved. Please try again.\" and keeps the choices", async () => {
    saveChorePreferences.mockResolvedValue({ ok: false, code: "NETWORK_ERROR" });
    renderProfile();

    await userEvent.click(await screen.findByRole("button", { name: "Bathroom" }));
    await userEvent.click(within(section("Set chore preferences")).getByRole("button", { name: "Save" }));

    expect(within(section("Set chore preferences")).getByRole("alert")).toHaveTextContent(NOT_SAVED);
    expect(chore("Bathroom")).toHaveAttribute("aria-pressed", "true");
    expect(showToast).not.toHaveBeenCalled();
  });

  it("AC8, AC15: Cancel goes back to the saved preferences", async () => {
    renderProfile();

    await userEvent.click(await screen.findByRole("button", { name: "Cooking" }));
    await userEvent.click(chore("Dishes"));
    await userEvent.click(within(section("Set chore preferences")).getByRole("button", { name: "Cancel" }));

    expect(chore("Dishes")).toHaveAttribute("aria-pressed", "true");
    expect(chore("Cooking")).toHaveAttribute("aria-pressed", "false");
    expect(saveChorePreferences).not.toHaveBeenCalled();
  });

  it("offers Try again when the preferences can't be loaded", async () => {
    getChorePreferences.mockResolvedValueOnce({ ok: false, code: "NETWORK_ERROR" });
    renderProfile();

    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("button", { name: "Dishes", pressed: true })).toBeInTheDocument();
  });
});

describe("Set household manager preferences", { tags: ["SCRUM-72"] }, () => {
  it("AC4, AC11: shows the three ways chores can be assigned, with the saved one checked", () => {
    renderProfile({ assignmentMethod: "rotate" });

    expect(method("Rotate evenly")).toBeChecked();
    expect(method("Match preferences")).not.toBeChecked();
    expect(method("Manager assigns")).toHaveAccessibleDescription("The household manager picks chores by hand.");
  });

  it("AC12: the owner saves a method and sees a confirmation", async () => {
    const updated = { ...household, assignmentMethod: "preferences" as const };
    saveAssignmentMethod.mockResolvedValue({ ok: true, household: updated });
    const { onHouseholdChange } = renderProfile();

    await userEvent.click(method("Match preferences"));
    await userEvent.click(within(section("Set household manager preferences")).getByRole("button", { name: "Save" }));

    expect(saveAssignmentMethod).toHaveBeenCalledWith("preferences");
    expect(onHouseholdChange).toHaveBeenCalledWith(updated);
    expect(showToast).toHaveBeenCalledWith("Household preferences saved.");
  });

  it("AC14: a failed save says \"Changes not saved. Please try again.\"", async () => {
    saveAssignmentMethod.mockResolvedValue({ ok: false, code: "NETWORK_ERROR" });
    renderProfile();

    await userEvent.click(method("Manager assigns"));
    await userEvent.click(within(section("Set household manager preferences")).getByRole("button", { name: "Save" }));

    expect(within(section("Set household manager preferences")).getByRole("alert")).toHaveTextContent(NOT_SAVED);
  });

  it("AC15: Cancel goes back to the saved method", async () => {
    renderProfile({ assignmentMethod: "manager" });

    await userEvent.click(method("Rotate evenly"));
    await userEvent.click(within(section("Set household manager preferences")).getByRole("button", { name: "Cancel" }));

    expect(method("Manager assigns")).toBeChecked();
    expect(saveAssignmentMethod).not.toHaveBeenCalled();
  });
});

// SCRUM-61 uses Set chore preferences' chore types as the chores to prefer (team decision,
// 2026-11-19); Add chore's Category connects a chore to them (AddChore.test.tsx).
describe("Preferring chores", { tags: ["SCRUM-61"] }, () => {
  const prefs = () => within(section("Set chore preferences"));

  it("AC1: the chore preferences list every kind of chore, each one markable", async () => {
    renderProfile();

    await prefs().findByRole("button", { name: "Dishes", pressed: true });
    for (const name of ["Laundry", "Vacuuming", "Trash & recycling", "Bathroom", "Yard Work", "Cooking", "Mopping"]) {
      expect(prefs().getByRole("button", { name })).toHaveAttribute("aria-pressed");
    }
  });

  it("AC2: marking and unmarking, then saving, saves them and confirms", async () => {
    saveChorePreferences.mockResolvedValue({ ok: true, preferences: { choreTypes: ["trash"], weeklyWorkload: "medium" } });
    renderProfile();

    await userEvent.click(await prefs().findByRole("button", { name: "Dishes" }));
    await userEvent.click(prefs().getByRole("button", { name: "Trash & recycling" }));
    await userEvent.click(prefs().getByRole("button", { name: "Save" }));

    expect(saveChorePreferences).toHaveBeenCalledWith({ choreTypes: ["trash"], weeklyWorkload: "medium" });
    expect(showToast).toHaveBeenCalledWith("Chore preferences saved.");
  });

  it("AC5: a failed save shows an error, and Save tries again", async () => {
    saveChorePreferences.mockResolvedValueOnce({ ok: false, code: "NETWORK_ERROR" });
    saveChorePreferences.mockResolvedValueOnce({ ok: true, preferences: saved });
    renderProfile();

    await userEvent.click(await prefs().findByRole("button", { name: "Save" }));
    expect(prefs().getByRole("alert")).toHaveTextContent(NOT_SAVED);

    await userEvent.click(prefs().getByRole("button", { name: "Save" }));
    expect(saveChorePreferences).toHaveBeenCalledTimes(2);
    expect(prefs().queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("Leaving the household", { tags: ["SCRUM-75"] }, () => {
  const withHousemate: Household = {
    ...household,
    members: [
      ...household.members,
      { userId: "u-ben", name: "Ben Ito", role: "member", joinedAt: "2026-10-18T00:00:00.000Z", choreTypes: [] },
    ],
  };
  const confirmation = () => screen.getByRole("alertdialog");

  beforeEach(() => {
    getCurrentHousehold.mockResolvedValue({ ok: true, household: withHousemate });
  });

  it("AC1: \"Leave household\" on the profile asks to confirm, with Leave and Cancel", async () => {
    renderProfile(withHousemate);

    await userEvent.click(screen.getByRole("button", { name: "Leave household" }));

    expect(confirmation()).toHaveAccessibleName("Leave Maple St House? Your open chores will become unassigned.");
    expect(within(confirmation()).getByRole("button", { name: "Leave" })).toBeInTheDocument();
    expect(within(confirmation()).getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("AC2: Cancel closes the confirmation and nothing changes", async () => {
    const { onLeft } = renderProfile(withHousemate);
    await userEvent.click(screen.getByRole("button", { name: "Leave household" }));

    await userEvent.click(within(confirmation()).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(leaveHousehold).not.toHaveBeenCalled();
    expect(onLeft).not.toHaveBeenCalled();
  });

  it("AC3: Leave takes the user out of the household", async () => {
    leaveHousehold.mockResolvedValue({ ok: true });
    const { onLeft } = renderProfile(withHousemate);
    await userEvent.click(screen.getByRole("button", { name: "Leave household" }));

    await userEvent.click(within(confirmation()).getByRole("button", { name: "Leave" }));

    expect(leaveHousehold).toHaveBeenCalledTimes(1);
    expect(onLeft).toHaveBeenCalledTimes(1);
  });

  it("AC9: the last member is told leaving deletes the household and its chores", async () => {
    getCurrentHousehold.mockResolvedValue({ ok: true, household });
    leaveHousehold.mockResolvedValue({ ok: true });
    const { onLeft } = renderProfile();

    await userEvent.click(screen.getByRole("button", { name: "Leave household" }));

    expect(confirmation()).toHaveAccessibleName(
      "You’re the last member of Maple St House. Leaving will delete the household and all of its chores.",
    );
    await userEvent.click(within(confirmation()).getByRole("button", { name: "Leave" }));
    expect(onLeft).toHaveBeenCalledTimes(1);
  });

  it("AC11: if leaving fails, says \"Something went wrong. Please try again.\" and the user stays", async () => {
    leaveHousehold.mockResolvedValue({ ok: false, code: "NETWORK_ERROR" });
    const { onLeft } = renderProfile(withHousemate);
    await userEvent.click(screen.getByRole("button", { name: "Leave household" }));

    await userEvent.click(within(confirmation()).getByRole("button", { name: "Leave" }));

    expect(within(confirmation()).getByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
    expect(onLeft).not.toHaveBeenCalled();
  });
});

describe("Profile information, laid out", () => {
  it("puts Edit Profile beside Name and Email, after them", () => {
    renderProfile();
    const info = section("Profile Information");
    const email = within(info).getByText("sarah.cameron@gmail.com");
    const edit = within(info).getByRole("button", { name: "Edit Profile" });

    expect(email.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("names the household manager's role", () => {
    renderProfile();
    expect(screen.getByText("Household Owner · Household manager")).toBeInTheDocument();
  });
});

describe("Who manages chores, on the profile", { tags: ["SCRUM-105"] }, () => {
  const style = (name: string) => within(section("Who manages chores")).getByRole("radio", { name });

  it("AC6: shows the household's choice; the owner can change it", () => {
    renderProfile({ managementStyle: "election", managerId: null });

    expect(style("Elect a manager")).toHaveAttribute("aria-checked", "true");
    expect(style("No manager")).toBeEnabled();
    expect(within(section("Who manages chores")).getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("AC6: other housemates see it read only", () => {
    renderProfile({ role: "member", managementStyle: "none", managerId: null });

    expect(style("No manager")).toHaveAttribute("aria-checked", "true");
    expect(style("Owner manages")).toBeDisabled();
    expect(within(section("Who manages chores")).queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(within(section("Who manages chores")).getByText("Only the household owner can change this.")).toBeInTheDocument();
  });

  it("AC7: the owner saves a new choice and sees \"Household preferences saved.\"", async () => {
    const updated = { ...household, managementStyle: "none" as const, managerId: null };
    saveManagementStyle.mockResolvedValue({ ok: true, household: updated });
    const { onHouseholdChange } = renderProfile();

    await userEvent.click(style("No manager"));
    await userEvent.click(within(section("Who manages chores")).getByRole("button", { name: "Save" }));

    expect(saveManagementStyle).toHaveBeenCalledWith("none");
    expect(onHouseholdChange).toHaveBeenCalledWith(updated);
    expect(showToast).toHaveBeenCalledWith("Household preferences saved.");
  });

  it("AC14: a failed save says \"Changes not saved. Please try again.\" and keeps the previous choice", async () => {
    saveManagementStyle.mockResolvedValue({ ok: false, code: "NETWORK_ERROR" });
    renderProfile();

    await userEvent.click(style("No manager"));
    await userEvent.click(within(section("Who manages chores")).getByRole("button", { name: "Save" }));

    expect(within(section("Who manages chores")).getByRole("alert")).toHaveTextContent(NOT_SAVED);
    await userEvent.click(within(section("Who manages chores")).getByRole("button", { name: "Cancel" }));
    expect(style("Owner manages")).toHaveAttribute("aria-checked", "true");
  });

  it("AC11: only the household manager sees Set household manager preferences", () => {
    renderProfile({ managementStyle: "election", managerId: "u-ben" });
    expect(screen.queryByRole("region", { name: "Set household manager preferences" })).not.toBeInTheDocument();
  });

  it("AC2: in Owner manages, the owner sets the assigned method and nobody votes", () => {
    renderProfile();
    expect(section("Set household manager preferences")).toBeInTheDocument();
    expect(screen.queryByText("The household manager election")).not.toBeInTheDocument();
  });

  it("AC3: in Elect a manager, the profile has the election", () => {
    renderProfile({ managementStyle: "election", managerId: null });
    expect(screen.getByText("The household manager election")).toBeInTheDocument();
  });

  it("AC4: in No manager, neither the election nor the assigned method", () => {
    renderProfile({ managementStyle: "none", managerId: null });
    expect(screen.queryByText("The household manager election")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Set household manager preferences" })).not.toBeInTheDocument();
  });
});
