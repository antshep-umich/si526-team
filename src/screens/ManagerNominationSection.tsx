import { useEffect, useId, useRef, useState } from "react";
import { getCurrentHousehold, type Household } from "../api/households.ts";
import {
  becomeManager,
  getManagerElection,
  setOpenToNomination,
  stepDown,
  voteForManager,
  type ManagerElection,
} from "../api/managerElection.ts";
import Avatar from "../components/Avatar.tsx";
import Button from "../components/Button.tsx";
import Chip from "../components/Chip.tsx";
import Collapse from "../components/Collapse.tsx";
import ThemedIcon from "../components/ThemedIcon.tsx";
import { usePolling } from "../usePolling.ts";
import ballot from "./ManagerNominationSection.module.css";
import styles from "./Profile.module.css";
import { FormError } from "./Screen.tsx";

// SCRUM-62 Household chore manager election, on your profile, in "Elect a manager" households
// (SCRUM-105). Top to bottom: your role, if any (the invitation with "Become household
// manager", AC3, AC9, and no Decline: turning nomination off is how you say no, Anthony,
// 2026-12-02; or that you're the manager); "Your vote", one row that drops down the ballot
// (AC1), where tapping a whole row moves your vote; then "Open to nomination" (AC2), which for
// the manager is "Step down" instead (AC12; only here, not on the House tab: Anthony,
// 2026-12-02). Not in Figma yet (placeholder, mockup chosen by Anthony 2026-12-02).

/** The story's words for a vote or setting that didn't save (AC15). */
export const NOMINATION_FAILED = "Something went wrong. Please try again.";

type Props = {
  /** The signed-in user, left out of the list: you nominate housemates. */
  userId: string;
  /** For the invitation: "Do you want to manage [Household]'s chores?" */
  householdName: string;
  /** After becoming manager, so the rest of the app sees it. */
  onHouseholdChange: (household: Household) => void;
};

type Loaded = { status: "loading" } | { status: "failed" } | { status: "ready"; election: ManagerElection };

const votesLabel = (votes: number) => (votes === 1 ? "1 vote" : `${votes} votes`);

export default function ManagerNominationSection({ userId, householdName, onHouseholdChange }: Props) {
  const id = useId();
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [listOpen, setListOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A refresh that started before a save could bring back the old vote; drop it.
  const writes = useRef(0);

  useEffect(() => {
    let cancelled = false;
    getManagerElection().then((result) => {
      if (cancelled) return;
      setLoaded(result.ok ? { status: "ready", election: result.election } : { status: "failed" });
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // Votes change as housemates vote: refresh quietly, keeping what's shown if a check fails.
  usePolling(() => {
    if (saving) return;
    const startedAt = writes.current;
    getManagerElection().then((result) => {
      if (result.ok && writes.current === startedAt) setLoaded({ status: "ready", election: result.election });
    });
  }, loaded.status === "ready");

  /** Saves a change; true when it saved. */
  async function save(write: () => ReturnType<typeof voteForManager>): Promise<boolean> {
    writes.current++;
    setSaving(true);
    setError(null);
    const result = await write();
    setSaving(false);
    if (!result.ok) {
      setError(NOMINATION_FAILED);
      // Someone may have opted out in the meantime: show the list as it is now.
      const fresh = await getManagerElection();
      if (fresh.ok) setLoaded({ status: "ready", election: fresh.election });
      return false;
    }
    setLoaded({ status: "ready", election: result.election });
    return true;
  }

  const election = loaded.status === "ready" ? loaded.election : null;
  const housemates = election?.nominees.filter((n) => n.userId !== userId) ?? [];
  const myVotes = election?.nominees.find((n) => n.userId === userId)?.votes ?? 0;
  const myChoice = election?.nominees.find((n) => n.userId === election.myVote) ?? null;
  const invited = election?.invitedUserIds.includes(userId) ?? false;

  /** "Become household manager" (AC6, AC9) or "Step down" (AC12): the household changes, so App reloads it. */
  async function changeRole(write: typeof becomeManager) {
    if (!(await save(write))) return;
    const fresh = await getCurrentHousehold();
    if (fresh.ok) onHouseholdChange(fresh.household);
  }
  const manager = election?.managerId === userId;

  return (
    <section className={styles.section} aria-labelledby={`${id}-heading`}>
      <div className={styles.sectionHeader}>
        <h2 id={`${id}-heading`} className={styles.sectionTitle}>
          Household manager
        </h2>
        <p className={styles.intro}>Vote for the housemate you would like to handle chore assignments.</p>
      </div>

      {loaded.status === "loading" && (
        <p className={styles.message} role="status">
          Loading nominations…
        </p>
      )}
      {loaded.status === "failed" && (
        // Not in Figma yet (placeholder), like the chore preferences' load error.
        <div className={styles.form}>
          <FormError message="Couldn't load nominations." />
          <div>
            <Button
              variant="outline"
              onClick={() => {
                setLoaded({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
          </div>
        </div>
      )}
      {election && (
        <>
          {manager ? (
            <div className={ballot.card}>
              <p className={ballot.cardTitle}>
                You <Chip tone="success">Household manager</Chip>
              </p>
            </div>
          ) : (
            (invited || election.managerId === null) && (
              <div className={ballot.card}>
                <p className={ballot.cardTitle}>{invited ? "You have the most votes" : "No Household Manager assigned"}</p>
                {invited && (
                  <p className={ballot.cardText}>
                    Your housemates voted for you. Do you want to manage {householdName}'s chores?
                  </p>
                )}
                <Button fullWidth onClick={() => changeRole(becomeManager)} disabled={saving}>
                  Become household manager
                </Button>
                {invited && <p className={ballot.hint}>Not interested? Turn off Open to nomination below.</p>}
              </div>
            )
          )}

          <div className={ballot.ballot}>
            <button
              type="button"
              className={ballot.voteRow}
              aria-expanded={listOpen}
              aria-controls={`${id}-nominees`}
              onClick={() => setListOpen((open) => !open)}
            >
              <span className={ballot.voteText}>
                <span className={ballot.voteLabel}>Your vote</span>
                <span className={ballot.voteName}>{myChoice?.name ?? "No vote yet"}</span>
              </span>
              <ThemedIcon name="chevronDown" className={`${ballot.chevron} ${listOpen ? ballot.up : ""}`} />
            </button>
            <Collapse open={listOpen} id={`${id}-nominees`}>
              {housemates.length === 0 ? (
                // Not in Figma yet (placeholder copy).
                <p className={ballot.empty}>No housemates are open to nomination yet.</p>
              ) : (
                <div className={ballot.list} role="radiogroup" aria-label="Housemates open to nomination">
                  {housemates.map((nominee) => {
                    const chosen = election.myVote === nominee.userId;
                    return (
                      <button
                        key={nominee.userId}
                        type="button"
                        role="radio"
                        aria-checked={chosen}
                        aria-label={nominee.name}
                        aria-describedby={`${id}-votes-${nominee.userId}`}
                        disabled={saving}
                        className={`${ballot.nominee} ${chosen ? ballot.chosen : ""}`}
                        onClick={() => {
                          if (!chosen) void save(() => voteForManager(nominee.userId));
                        }}
                      >
                        <Avatar name={nominee.name} />
                        <span className={ballot.nomineeText}>
                          <span className={ballot.nomineeName}>{nominee.name}</span>
                          <span className={ballot.nomineeVotes}>
                            <span id={`${id}-votes-${nominee.userId}`}>{votesLabel(nominee.votes)}</span>
                            {chosen && " · Your vote"}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </Collapse>
          </div>

          {manager ? (
            // Not in Figma yet (placeholder): where Open to nomination is for everyone else.
            <div className={ballot.stepDown}>
              <Button
                variant="outline"
                onClick={() => changeRole(stepDown)}
                disabled={saving}
                aria-describedby={`${id}-step-down`}
              >
                Step down
              </Button>
              <p id={`${id}-step-down`} className={ballot.hint}>
                You'll stop managing chores and won't be open to nomination. The next nominee is invited.
              </p>
            </div>
          ) : (
            <button
              type="button"
              role="switch"
              aria-checked={election.openToNomination}
              aria-labelledby={`${id}-open-label`}
              aria-describedby={`${id}-open-hint`}
              className={styles.switchRow}
              disabled={saving}
              onClick={() => save(() => setOpenToNomination(!election.openToNomination))}
            >
              <span className={styles.switchText}>
                <span id={`${id}-open-label`} className={styles.label}>
                  Open to nomination
                </span>
                <span id={`${id}-open-hint`} className={styles.methodDescription}>
                  {election.openToNomination
                    ? `Housemates can vote for you. You have ${votesLabel(myVotes)}.`
                    : "Housemates can't vote for you."}
                </span>
              </span>
              <span className={styles.switchTrack} aria-hidden="true">
                <span className={styles.switchThumb} />
              </span>
            </button>
          )}
          <FormError message={error} />
        </>
      )}
    </section>
  );
}
