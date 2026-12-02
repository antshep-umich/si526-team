import { findNoticesFor, type HouseholdNotice } from "../models/notices.js";
import { setNoticesSeen, type Membership } from "../models/memberships.js";
import { ServiceError } from "./errors.js";

// Household notices (SCRUM-75 AC8, SCRUM-62, SCRUM-105): "[Name] left the household." and the
// manager, chore and style news, for everyone in it or for one member. Each member sees a
// notice once: the app shows the unseen ones, then marks them seen. Nobody sees a notice for
// everyone that they caused themselves.
// A member never sees notices from before they joined (noticesSeenAt starts at joining).

export type { HouseholdNotice };

/** The member's household notices they haven't seen yet, oldest first. */
export function unseenNotices(membership: Membership): Promise<HouseholdNotice[]> {
  return findNoticesFor(membership.householdId, membership.userId, membership.noticesSeenAt);
}

/**
 * Marks notices up to `through` (an ISO 8601 timestamp, the newest one shown) as seen.
 * Never goes backwards, or past now.
 */
export async function markNoticesSeen(membership: Membership, through: unknown): Promise<void> {
  const time = typeof through === "string" ? Date.parse(through) : Number.NaN;
  if (Number.isNaN(time)) throw new ServiceError("VALIDATION_ERROR", "through must be an ISO 8601 timestamp");
  const seenAt = new Date(Math.min(time, Date.now()));
  if (seenAt > membership.noticesSeenAt) await setNoticesSeen(membership.userId, seenAt);
}
