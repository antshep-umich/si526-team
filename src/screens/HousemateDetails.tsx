import type { HouseholdMember } from "../../shared/api.ts";
import { CHORE_TYPES, type ChoreType } from "../../shared/preferences.ts";
import DetailsPanel, { DetailsLink } from "../components/DetailsPanel.tsx";
import { ProgressBar } from "../components/ProgressCard.tsx";
import { isMine, weeklyProgress } from "../chores.ts";
import { localDateOf, startOfWeek, today as localToday } from "../dates.ts";
import { useChoreList } from "../useChoreList.ts";
import styles from "./House.module.css";

// What drops down under a row of the House tab (SCRUM-63 View user chore preference; SCRUM-74
// AC2), in the chore card's dropdown (DetailsPanel): when they joined and their week's progress
// (both team additions, Anthony 2026-11-30), then their preferred chores, view only. On your own
// row, a link to change yours on your profile. Names only, never emails. Not in Figma yet
// (placeholder, README Conflicts row 59). Mounted only while open, so the week's chores load
// and refresh only then; preferences come with the House page, which refreshes itself.

export const noPreferences = (name: string) => `${name} hasn’t picked any preferred chores yet.`;
export const NO_PREFERENCES_YOU = "You haven’t picked any preferred chores yet.";
export const WEEK_FAILED = "We couldn’t load this week’s chores. Please try again.";

/** "Oct 17, 2026": the day they joined, on this phone's calendar. */
export function joinedDate(joinedAt: string): string {
  const [year, month, day] = localDateOf(joinedAt).split("-").map(Number);
  return new Date(year!, month! - 1, day!).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** The chore types' labels, A to Z (SCRUM-63 AC1). */
export function preferredChoreLabels(choreTypes: readonly ChoreType[]): string[] {
  return CHORE_TYPES.filter((type) => choreTypes.includes(type.id))
    .map((type) => type.label)
    .sort((a, b) => a.localeCompare(b));
}

/** "2 of 3 chores done, 1 late", or "No chores due" (the Progress card's words, as a sentence). */
export function weekSummary({ done, total, late }: { done: number; total: number; late: number }): string {
  if (total === 0) return "No chores due";
  return `${done} of ${total} chores done${late > 0 ? `, ${late} late` : ""}`;
}

type Props = {
  member: HouseholdMember;
  /** Your own row: "You" wording and a link to your profile's preferences. */
  you: boolean;
  onEditPreferences: () => void;
};

export default function HousemateDetails({ member, you, onEditPreferences }: Props) {
  const labels = preferredChoreLabels(member.choreTypes);
  const preferred =
    labels.length === 0 ? (
      you ? NO_PREFERENCES_YOU : noPreferences(member.name)
    ) : (
      <ul className={styles.preferred} aria-label={you ? "Your preferred chores" : `${member.name}’s preferred chores`}>
        {labels.map((label) => (
          <li key={label}>{label}</li>
        ))}
      </ul>
    );

  return (
    <DetailsPanel
      rows={[
        ["Joined:", joinedDate(member.joinedAt)],
        ["This week:", <ThisWeek userId={member.userId} />],
        ["Preferred chores:", preferred],
      ]}
      link={
        you && (
          <DetailsLink onClick={onEditPreferences}>{labels.length === 0 ? "Set preferences" : "Edit preferences"}</DetailsLink>
        )
      }
    />
  );
}

/** Their chores due this week, as the Chore List's Progress card counts them, with its bar. */
function ThisWeek({ userId }: { userId: string }) {
  const today = localToday();
  const { list, retry } = useChoreList(startOfWeek(today));

  if (list.status === "loading") return <span role="status">Loading…</span>;
  if (list.status === "failed") {
    // Not in Figma yet (placeholder): their chores couldn't be loaded.
    return (
      <div className={styles.week}>
        <span role="alert">{WEEK_FAILED}</span>
        <DetailsLink className={styles.retry} onClick={retry}>
          Retry
        </DetailsLink>
      </div>
    );
  }
  const progress = weeklyProgress(
    list.chores.filter((chore) => isMine(chore, userId)),
    today,
  );
  const summary = weekSummary(progress);
  return (
    <div className={styles.week}>
      <span>{summary}</span>
      {progress.total > 0 && <ProgressBar {...progress} label={summary} />}
    </div>
  );
}
