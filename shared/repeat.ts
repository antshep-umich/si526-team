// SCRUM-104 recurring chores: how often a chore repeats, and when the next one is due. Shared by
// the Add / Edit chore form and the API. A chore that doesn't repeat stores null.

export const REPEAT_OPTIONS = [
  { id: "none", label: "Does not repeat" },
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "biweekly", label: "Every 2 weeks" },
  { id: "monthly", label: "Monthly" },
] as const;

/** What's stored on a repeating chore. */
export type RepeatInterval = Exclude<(typeof REPEAT_OPTIONS)[number]["id"], "none">;

/** The interval; null for none (missing, "", "none"); undefined if it isn't an option. */
export function parseRepeat(value: unknown): RepeatInterval | null | undefined {
  if (value === undefined || value === null || value === "" || value === "none") return null;
  return REPEAT_OPTIONS.some((o) => o.id === value) ? (value as RepeatInterval) : undefined;
}

const LABELS: Record<RepeatInterval, string> = {
  daily: "Repeats daily",
  weekly: "Repeats weekly",
  biweekly: "Repeats every 2 weeks",
  monthly: "Repeats monthly",
};

/** "Repeats weekly" (SCRUM-104 AC2). */
export function repeatLabel(interval: RepeatInterval): string {
  return LABELS[interval];
}

/**
 * The next due date ("YYYY-MM-DD") after `dueDate` (AC3). Monthly keeps the day of the month,
 * or the month's last day when it's shorter (AC7: Jan 31 → Feb 28 or 29).
 */
export function nextDueDate(dueDate: string, interval: RepeatInterval): string {
  const [year, month, day] = dueDate.split("-").map(Number) as [number, number, number];
  let next: Date;
  if (interval === "monthly") {
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate(); // of the next month
    next = new Date(Date.UTC(year, month, Math.min(day, lastDay)));
  } else {
    const days = interval === "daily" ? 1 : interval === "weekly" ? 7 : 14;
    next = new Date(Date.UTC(year, month - 1, day + days));
  }
  return next.toISOString().slice(0, 10);
}
