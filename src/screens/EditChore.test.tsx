// Edit chore (Figma "Home - Edit chore"): the Add chore form, filled in with the chore's.
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChoreType } from "../../shared/preferences.ts";
import type { Household } from "../api/households.ts";
import type { Chore } from "../chores.ts";
import EditChore from "./EditChore.tsx";

const { editChore, listChores, getCurrentHousehold, deleteChore } = vi.hoisted(() => ({
  deleteChore: vi.fn(),
  editChore: vi.fn(),
  listChores: vi.fn(),
  getCurrentHousehold: vi.fn(),
}));
vi.mock("../api/chores.ts", () => ({ editChore, listChores, deleteChore }));
vi.mock("../api/households.ts", () => ({ getCurrentHousehold }));

const member = (userId: string, name: string) => ({
  userId,
  name,
  role: "member" as const,
  joinedAt: "2026-10-17T00:00:00.000Z",
  choreTypes: [] as ChoreType[],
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
  role: "owner",
  members: [member("u-ana", "Ana Lopez"), member("u-ben", "Ben Ito")],
};

// Due yesterday, so it's overdue: the date may stay, but can't move to another past day.
const chore: Chore = {
  id: "c1",
  name: "Take out trash",
  notes: "Bins by the gate",
  dueDate: "2026-10-28",
  assignee: { userId: "u-ben", name: "Ben Ito" },
  createdBy: { userId: "u-ana", name: "Ana Lopez" },
  createdAt: "2026-10-20T16:00:00.000Z",
  completedAt: null,
  completedBy: null,
};

function renderEditChore(edited: Chore = chore) {
  const callbacks = { onSaved: vi.fn(), onCancel: vi.fn(), onDeleted: vi.fn() };
  render(<EditChore household={household} userId="u-ana" chore={edited} {...callbacks} />);
  return callbacks;
}

const save = () => userEvent.click(screen.getByRole("button", { name: "Save chore" }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 29, 12)); // Thursday, Oct 29 2026
  getCurrentHousehold.mockResolvedValue({ ok: true, household });
  listChores.mockResolvedValue({ ok: true, chores: [chore] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("Edit chore", () => {
  it("shows the chore's name, assignee, due date and notes under the household's name", async () => {
    renderEditChore();

    expect(screen.getByRole("heading", { level: 1, name: "Edit chore" })).toBeInTheDocument();
    expect(screen.getByText("Maple St House")).toBeInTheDocument();
    expect(screen.getByLabelText("Chore name")).toHaveValue("Take out trash");
    expect(screen.getByRole("combobox", { name: "Assigned to" })).toHaveTextContent("Ben Ito");
    expect(screen.getByLabelText("Due date")).toHaveValue("2026-10-28");
    expect(screen.getByLabelText("Notes (optional)")).toHaveValue("Bins by the gate");
  });

  it("saves the changes and hands back the saved chore", async () => {
    const saved = { ...chore, name: "Recycling", assignee: { userId: "u-ana", name: "Ana Lopez" } };
    editChore.mockResolvedValue({ ok: true, chore: saved });
    const { onSaved } = renderEditChore();

    await userEvent.clear(screen.getByLabelText("Chore name"));
    await userEvent.type(screen.getByLabelText("Chore name"), "Recycling");
    await userEvent.click(screen.getByRole("combobox", { name: "Assigned to" }));
    await userEvent.click(screen.getByRole("option", { name: "You" }));
    await save();

    expect(editChore).toHaveBeenCalledWith("c1", {
      name: "Recycling",
      assigneeId: "u-ana",
      dueDate: "2026-10-28",
      notes: "Bins by the gate",
    });
    expect(onSaved).toHaveBeenCalledWith(saved);
  });

  it("keeps a due date that has passed, but won't move it to another past day", async () => {
    editChore.mockResolvedValue({ ok: true, chore });
    renderEditChore();

    fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2026-10-27" } });
    await save();
    expect(screen.getByText("Due date can't be in the past.")).toBeInTheDocument();
    expect(editChore).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2026-10-28" } });
    await save();
    expect(editChore).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["CHORE_NOT_FOUND", "Chore no longer available."],
    ["NETWORK_ERROR", "Couldn't save this chore. Please try again."],
  ])("says why it couldn't save (%s)", async (code, message) => {
    editChore.mockResolvedValue({ ok: false, code });
    const { onSaved } = renderEditChore();

    await save();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("AC15: an edit refused because you're no longer allowed says something went wrong", { tags: ["SCRUM-62"] }, async () => {
    editChore.mockResolvedValue({ ok: false, code: "NOT_ALLOWED_TO_EDIT" });
    const { onSaved } = renderEditChore();

    await save();

    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("goes back without saving on Cancel", async () => {
    const { onCancel } = renderEditChore();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(editChore).not.toHaveBeenCalled();
  });
});

describe("Chore category", { tags: ["SCRUM-61"] }, () => {
  it("shows the chore's category and keeps it when saving", async () => {
    editChore.mockResolvedValue({ ok: true, chore });
    renderEditChore({ ...chore, category: "trash" });

    expect(screen.getByRole("combobox", { name: "Category (optional)" })).toHaveTextContent("Trash & recycling");
    await save();

    expect(editChore).toHaveBeenCalledWith("c1", expect.objectContaining({ category: "trash" }));
  });

  it("clears the category with No category", async () => {
    editChore.mockResolvedValue({ ok: true, chore });
    renderEditChore({ ...chore, category: "trash" });

    await userEvent.click(screen.getByRole("combobox", { name: "Category (optional)" }));
    await userEvent.click(screen.getByRole("option", { name: "No category" }));
    await save();

    expect(editChore.mock.lastCall![1]).not.toHaveProperty("category");
  });
});

describe("Suggested housemates when editing", { tags: ["SCRUM-64"] }, () => {
  it("AC1: Edit chore suggests who prefers the chore, not counting the chore being edited", async () => {
    const house = { ...household, members: [member("u-ana", "Ana Lopez"), { ...member("u-ben", "Ben Ito"), choreTypes: ["trash" as const] }] };
    getCurrentHousehold.mockResolvedValue({ ok: true, household: house });
    // Ben's only open chore is this one.
    renderEditChore({ ...chore, category: "trash" });

    await userEvent.click(screen.getByRole("combobox", { name: "Assigned to" }));

    const suggested = await screen.findByRole("group", { name: "Suggested" });
    expect(screen.getByRole("option", { name: "Ben Ito · Prefers this chore · 0 open chores" })).toBeInTheDocument();
    expect(suggested).toContainElement(screen.getByRole("option", { name: /^Ben Ito/ }));
    expect(screen.getByRole("group", { name: "Everyone else" })).toContainElement(screen.getByRole("option", { name: "You" }));
  });
});

describe("Repeat in Edit chore", { tags: ["SCRUM-104"] }, () => {
  it("AC1: shows the chore's repeat, filled in", () => {
    renderEditChore({ ...chore, repeat: "biweekly" });
    expect(screen.getByRole("combobox", { name: "Repeat" })).toHaveTextContent("Every 2 weeks");
  });

  it("AC4: changing it to Does not repeat saves that", async () => {
    editChore.mockResolvedValue({ ok: true, chore });
    renderEditChore({ ...chore, repeat: "weekly" });
    await userEvent.click(screen.getByRole("combobox", { name: "Repeat" }));
    await userEvent.click(screen.getByRole("option", { name: "Does not repeat" }));

    await save();

    expect(editChore).toHaveBeenCalledWith("c1", expect.not.objectContaining({ repeat: expect.anything() }));
  });
});

describe("Deleting a chore from Edit chore", () => {
  it("asks first; Delete deletes it and leaves", async () => {
    deleteChore.mockResolvedValue({ ok: true });
    const { onDeleted } = renderEditChore();

    await userEvent.click(screen.getByRole("button", { name: "Delete chore" }));
    const confirm = screen.getByRole("alertdialog");
    expect(confirm).toHaveTextContent("Delete Take out trash? This can't be undone.");
    await userEvent.click(within(confirm).getByRole("button", { name: "Delete" }));

    expect(deleteChore).toHaveBeenCalledWith("c1");
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it("Cancel keeps the chore", async () => {
    const { onDeleted } = renderEditChore();

    await userEvent.click(screen.getByRole("button", { name: "Delete chore" }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));

    expect(deleteChore).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("says when it couldn't delete", async () => {
    deleteChore.mockResolvedValue({ ok: false, code: "NETWORK_ERROR" });
    const { onDeleted } = renderEditChore();

    await userEvent.click(screen.getByRole("button", { name: "Delete chore" }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("Couldn't delete this chore. Please try again.")).toBeInTheDocument();
    expect(onDeleted).not.toHaveBeenCalled();
  });
});
