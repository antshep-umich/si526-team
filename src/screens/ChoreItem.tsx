import type { Household } from "../api/households.ts";
import ChoreCard, { type ChoreCardPanel } from "../components/ChoreCard.tsx";
import { choreDetails, choreStatus, isMine, type Chore } from "../chores.ts";
import { describeDay, formatDate, localDateOf } from "../dates.ts";
import { statusLabel } from "../history.ts";
import { canEditChore } from "../../shared/chores.ts";
import { REPEAT_OPTIONS } from "../../shared/repeat.ts";

// One chore in a list, as the Chore List (SCRUM-7, 8) and the Schedule (SCRUM-73) show it:
// the chore card with its checkbox for the assignee and its dropdown of details (SCRUM-53).

/** SCRUM-62 AC13's message. */
export const NO_MANAGER_NOTE = "No Household Manager assigned. Claim role in House tab.";

export type ChoreItemProps = {
  chore: Chore;
  household: Household;
  userId: string;
  today: string;
  /** Marks it done or undoes it. Only offered to the assignee (SCRUM-8). */
  onToggle: (chore: Chore) => void;
  busy: boolean;
  /** Opens Edit chore from the pencil (the household manager, or anyone with no manager). */
  onEditChore: (chore: Chore) => void;
  /** Opens the chore's history (SCRUM-45), from "View history". */
  onOpenChore: (choreId: string) => void;
};

export default function ChoreItem({ chore, household, userId, today, onToggle, busy, onEditChore, onOpenChore }: ChoreItemProps) {
  const person = (who: { userId: string; name: string } | null) =>
    !who ? "Someone who left" : who.userId === userId ? "You" : who.name;

  /**
   * The dropdown (SCRUM-7 AC11 and SCRUM-53; Figma "Schedule", 837:1483): Figma's
   * "Assigned To:" and "Chore Details:", with the due date, status and "Last done" the
   * stories ask for. The pencil only for those who may edit it (canEditChore: the household
   * manager, or anyone with no manager); while an election household has no manager, AC13's
   * message where the pencil would be (SCRUM-62).
   */
  const rows: [string, string][] = [
    ["Assigned To:", chore.assignee ? person(chore.assignee) : "Unassigned"],
    ["Due date:", formatDate(chore.dueDate, today)],
    ["Status:", statusLabel(chore, today)],
  ];
  if (chore.completedAt) {
    rows.push(["Last done:", `${describeDay(localDateOf(chore.completedAt), today)} by ${person(chore.completedBy)}`]);
  }
  // SCRUM-104 AC2: how often it repeats ("Weekly", "Every 2 weeks").
  const repeat = REPEAT_OPTIONS.find((o) => o.id === chore.repeat);
  if (repeat) rows.push(["Repeats:", repeat.label]);
  rows.push(["Chore Details:", chore.notes ?? "No description added."]);
  const editable = canEditChore(household, userId);
  const awaitingManager = household.managementStyle === "election" && household.managerId === null;
  const panel: ChoreCardPanel = {
    rows,
    onEdit: editable ? () => onEditChore(chore) : undefined,
    editNote: awaitingManager ? NO_MANAGER_NOTE : undefined,
    onViewHistory: () => onOpenChore(chore.id),
  };

  return (
    <ChoreCard
      name={chore.name}
      details={choreDetails(chore, userId, today)}
      status={choreStatus(chore, today)}
      onToggle={isMine(chore, userId) ? () => onToggle(chore) : undefined}
      busy={busy}
      panel={panel}
    />
  );
}
