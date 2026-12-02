import { useEffect, useId, useState } from "react";
import type { HouseholdMember } from "../../shared/api.ts";
import { getCurrentHousehold, type Household } from "../api/households.ts";
import { becomeManager, stepDown, type ManagerElectionResult } from "../api/managerElection.ts";
import Avatar from "../components/Avatar.tsx";
import Button from "../components/Button.tsx";
import Chip from "../components/Chip.tsx";
import Collapse from "../components/Collapse.tsx";
import { DetailsLink } from "../components/DetailsPanel.tsx";
import ThemedIcon from "../components/ThemedIcon.tsx";
import { useToast } from "../components/Toast.tsx";
import { inviteLink } from "../inviteLink.ts";
import { usePolling } from "../usePolling.ts";
import Header from "./Header.tsx";
import styles from "./House.module.css";
import HousemateDetails from "./HousemateDetails.tsx";

// SCRUM-74 House Page. Not in Figma yet (placeholder): built from the design system as agreed
// in docs/superpowers/specs/2026-11-15-house-tab-design.md (README Conflicts rows 35 and 36).

type HouseProps = {
  /** The signed-in user, whose row says "You". */
  userId: string;
  /** Opens your profile, from "Edit preferences" in your own row's dropdown (SCRUM-63 AC3). */
  onOpenProfile: () => void;
  /** After becoming manager or stepping down here, so the rest of the app sees it. */
  onHouseholdChange: (household: Household) => void;
};

/** SCRUM-62 AC15's words. */
export const ROLE_CHANGE_FAILED = "Something went wrong. Please try again.";

type State = { status: "loading" } | { status: "failed" } | { status: "ready"; household: Household };

export default function House({ userId, onOpenProfile, onHouseholdChange }: HouseProps) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [inviting, setInviting] = useState(false);
  const showToast = useToast();

  useEffect(() => {
    let cancelled = false;
    getCurrentHousehold().then((result) => {
      if (!cancelled) setState(result.ok ? { status: "ready", household: result.household } : { status: "failed" });
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // Housemates who join or leave show up without a refresh; a failed check changes nothing.
  usePolling(() => {
    getCurrentHousehold().then((result) => {
      if (result.ok) setState({ status: "ready", household: result.household });
    });
  }, state.status === "ready");

  if (state.status !== "ready") {
    return (
      <main className={styles.page}>
        <Header title="House" />
        {state.status === "loading" ? (
          // Not in Figma yet (placeholder): the loading indicator.
          <p className={styles.message} role="status">
            Loading your household…
          </p>
        ) : (
          <div className={styles.failed}>
            <p className={styles.message} role="alert">
              We couldn't load your household. Please try again.
            </p>
            <Button
              variant="outline"
              onClick={() => {
                setState({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              Retry
            </Button>
          </div>
        )}
      </main>
    );
  }

  const { household } = state;
  const count = household.members.length;
  // You first, then everyone else in the order they joined.
  const members = [
    ...household.members.filter((m) => m.userId === userId),
    ...household.members.filter((m) => m.userId !== userId),
  ];

  async function share() {
    const url = inviteLink(household.inviteCode);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `Join ${household.name}`,
          text: `Join ${household.name} on JAALS Chore Tracker.`,
          url,
        });
        return;
      } catch (error) {
        // Closing the share sheet does nothing; any other failure falls back to copying.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast("Invite link copied.");
    } catch {
      // Not in the story: neither sharing nor copying works in this browser.
      showToast("Couldn't copy the invite link. Press and hold the code to copy it instead.");
    }
  }

  return (
    <main className={styles.page}>
      <Header title={household.name}>
        <p className={styles.count}>{count === 1 ? "1 member" : `${count} members`}</p>
      </Header>

      {household.managementStyle !== "none" && (
        <ManagerCard
          household={household}
          userId={userId}
          onChanged={(next) => {
            setState({ status: "ready", household: next });
            onHouseholdChange(next);
          }}
        />
      )}

      <section className={styles.section} aria-labelledby="housemates-title">
        <h2 id="housemates-title" className={styles.sectionTitle}>
          Housemates
        </h2>
        <ul className={`${styles.card} ${styles.rows}`}>
          {members.map((member) => (
            <HousemateRow
              key={member.userId}
              member={member}
              you={member.userId === userId}
              manager={member.userId === household.managerId}
              onOpenProfile={onOpenProfile}
            />
          ))}
        </ul>
      </section>

      {inviting ? (
        <section className={`${styles.card} ${styles.invite}`} aria-label="Invite code">
          <p className={styles.overline}>Invite code</p>
          <p className={styles.code}>{household.inviteCode}</p>
          <p className={styles.hint}>Share this code so your housemates can join.</p>
          <button type="button" className={styles.share} aria-label="Share invite link" onClick={share}>
            <ThemedIcon name="share" />
          </button>
        </section>
      ) : (
        <Button variant="outline" fullWidth onClick={() => setInviting(true)}>
          Invite housemates
        </Button>
      )}
    </main>
  );
}

/**
 * One housemate: their row opens a dropdown, as a chore card's does (SCRUM-74 AC2, SCRUM-63;
 * Anthony 2026-11-30), instead of a profile screen.
 */
function HousemateRow({
  member,
  you,
  manager,
  onOpenProfile,
}: {
  member: HouseholdMember;
  you: boolean;
  /** The household manager gets the chip (SCRUM-74 AC1). */
  manager: boolean;
  onOpenProfile: () => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <li className={styles.row}>
      <button
        type="button"
        className={styles.rowButton}
        aria-label={you ? `${member.name} (You)` : member.name}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((was) => !was)}
      >
        <Avatar name={member.name} />
        <span className={styles.nameBlock}>
          <span className={styles.name}>{member.name}</span>
          {(you || manager) && (
            // Under the name, so a long name never wraps around the chip.
            <span className={styles.tags}>
              {you && <span className={styles.you}>You</span>}
              {manager && <Chip tone="success">Household manager</Chip>}
            </span>
          )}
        </span>
        <ThemedIcon name="chevronDown" className={`${styles.chevron} ${open ? styles.up : ""}`} />
      </button>
      <Collapse open={open} id={panelId} lazy>
        <HousemateDetails member={member} you={you} onEditPreferences={onOpenProfile} />
      </Collapse>
    </li>
  );
}

/**
 * The household manager card (SCRUM-74 AC3, SCRUM-62, SCRUM-105). Not in Figma yet
 * (placeholder). Who manages: the owner ("Owner manages", no buttons) or the elected manager,
 * or "No Household Manager assigned". In an election, "Become household manager" for everyone
 * while there's no manager (AC9) and for whoever is invited (AC3, AC4), with "You have the most
 * votes" for them; "Step down" for the manager (AC12). Not shown with "No manager".
 */
function ManagerCard({
  household,
  userId,
  onChanged,
}: {
  household: Household;
  userId: string;
  onChanged: (household: Household) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const manager = household.members.find((m) => m.userId === household.managerId) ?? null;
  const election = household.managementStyle === "election";
  const invited = election && household.invitedUserIds.includes(userId);
  const canBecome = election && household.managerId !== userId && (household.managerId === null || invited);
  const canStepDown = election && household.managerId === userId;

  async function change(write: () => Promise<ManagerElectionResult>) {
    setBusy(true);
    setError(null);
    const result = await write();
    // Someone else became manager first (or the style changed): show the household as it is now.
    if (!result.ok && result.code !== "MANAGER_ROLE_UNAVAILABLE") setError(ROLE_CHANGE_FAILED);
    const fresh = await getCurrentHousehold();
    setBusy(false);
    if (fresh.ok) onChanged(fresh.household);
  }

  return (
    <section className={`${styles.card} ${styles.managerCard}`} aria-label="Household manager">
      <div className={styles.manager}>
        {manager ? (
          <Avatar name={manager.name} />
        ) : (
          <span className={styles.managerAvatar} aria-hidden="true">
            ?
          </span>
        )}
        <div>
          <p className={styles.managerLabel}>Household manager</p>
          <p className={styles.managerName}>
            {manager ? manager.name : "No Household Manager assigned"}
            {manager?.userId === userId && <span className={styles.you}> You</span>}
          </p>
        </div>
      </div>
      {invited && (
        <div className={styles.invitation}>
          <p className={styles.invitationTitle}>You have the most votes</p>
          <p className={styles.invitationText}>
            Your housemates voted for you. Do you want to manage {household.name}'s chores?
          </p>
        </div>
      )}
      {canBecome && (
        <Button fullWidth onClick={() => change(becomeManager)} disabled={busy}>
          Become household manager
        </Button>
      )}
      {canStepDown && (
        <DetailsLink className={styles.stepDown} onClick={() => change(stepDown)} disabled={busy}>
          Step down
        </DetailsLink>
      )}
      {error && (
        <p className={styles.roleError} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
