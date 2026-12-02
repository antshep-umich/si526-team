// SCRUM-105 "Who manages chores": a household is run by its owner, by a manager the
// housemates elect (SCRUM-62), or by nobody. These rules decide who the manager is, who is
// invited to become it, and who may edit chores; the server and the app both use them.
// docs/superpowers/specs/2026-12-02-household-management-design.md

export const MANAGEMENT_STYLES = [
  { id: "owner", label: "Owner manages", description: "Only the household owner edits and reassigns chores." },
  { id: "election", label: "Elect a manager", description: "Housemates vote. Only the manager edits and reassigns chores." },
  { id: "none", label: "No manager", description: "Anyone can edit and reassign any chore." },
] as const;

export type ManagementStyle = (typeof MANAGEMENT_STYLES)[number]["id"];

/** Returns the style, or null if it isn't one of MANAGEMENT_STYLES. */
export function parseManagementStyle(value: unknown): ManagementStyle | null {
  return MANAGEMENT_STYLES.some((style) => style.id === value) ? (value as ManagementStyle) : null;
}

/** The household manager's userId: the owner, the elected manager, or nobody, by style. */
export function managerOf(household: {
  managementStyle: ManagementStyle;
  ownerId: string | null;
  electedManagerId: string | null;
}): string | null {
  switch (household.managementStyle) {
    case "owner":
      return household.ownerId;
    case "election":
      return household.electedManagerId;
    case "none":
      return null;
  }
}

/**
 * Who is invited to become household manager (SCRUM-62 AC3–AC5, AC8): the housemates open to
 * nomination with the most votes, as long as they have at least one and, when there is a
 * manager, strictly more than the manager. Votes for someone not open to nomination don't
 * count. Oldest member first, as `members` is ordered.
 */
export function invitedMembers(
  members: readonly { userId: string; openToNomination: boolean; voteFor: string | null }[],
  managerId: string | null,
): string[] {
  const open = new Set(members.filter((m) => m.openToNomination).map((m) => m.userId));
  const votes = new Map<string, number>();
  for (const m of members) {
    if (m.voteFor !== null && open.has(m.voteFor)) votes.set(m.voteFor, (votes.get(m.voteFor) ?? 0) + 1);
  }
  const managerVotes = managerId === null ? 0 : (votes.get(managerId) ?? 0);
  const rivals = members.filter((m) => open.has(m.userId) && m.userId !== managerId);
  const most = Math.max(0, ...rivals.map((m) => votes.get(m.userId) ?? 0));
  if (most === 0 || most <= managerVotes) return [];
  return rivals.filter((m) => (votes.get(m.userId) ?? 0) === most).map((m) => m.userId);
}
