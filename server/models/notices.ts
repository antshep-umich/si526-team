import { getPrisma } from "../db.js";
import type { HouseholdNotice, Prisma } from "../generated/prisma/client.js";

// The HouseholdNotice table (SCRUM-75 AC8, SCRUM-62, SCRUM-105): news for a household's
// members, such as "[Name] left the household." Each member's Membership.noticesSeenAt says
// what they've seen. A notice is for everyone in the household, except whoever caused it
// (actorId), or for one member (recipientId). Most notices are written in the same
// transaction as the change they report (memberships.ts, households.ts).

export type { HouseholdNotice };
export type HouseholdNoticeKind = HouseholdNotice["kind"];

/** A notice to write, for the household it's written in. */
export type NoticeInput = {
  kind: HouseholdNoticeKind;
  personName: string;
  recipientId?: string;
  actorId?: string;
  choreName?: string;
};

/** Writes the notices with `db` (a transaction, or the client). Nothing for none. */
export async function writeNotices(
  db: Prisma.TransactionClient,
  householdId: string,
  notices: readonly NoticeInput[],
): Promise<void> {
  if (notices.length === 0) return;
  await db.householdNotice.createMany({ data: notices.map((notice) => ({ householdId, ...notice })) });
}

/** Writes the notices on their own (a chore reassignment's, SCRUM-62 AC10). */
export function createNotices(householdId: string, notices: readonly NoticeInput[]): Promise<void> {
  return writeNotices(getPrisma(), householdId, notices);
}

/** The member's notices after `after`, oldest first: theirs, and everyone's they didn't cause. */
export function findNoticesFor(householdId: string, userId: string, after: Date): Promise<HouseholdNotice[]> {
  return getPrisma().householdNotice.findMany({
    where: {
      householdId,
      createdAt: { gt: after },
      OR: [{ recipientId: userId }, { recipientId: null, OR: [{ actorId: null }, { actorId: { not: userId } }] }],
    },
    orderBy: { createdAt: "asc" },
  });
}
