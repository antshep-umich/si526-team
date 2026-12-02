import type { ManagerElectionResponse } from "../../shared/api.ts";

// SCRUM-62 household manager election: nominations, votes, becoming manager and stepping
// down. Never throws: failures come back as { ok: false, code }.

export type ManagerElection = ManagerElectionResponse;
export type ManagerElectionResult = { ok: true; election: ManagerElection } | { ok: false; code: string };

const ELECTION = "/api/households/current/manager-election";

async function send(path: string, init?: RequestInit): Promise<ManagerElectionResult> {
  try {
    const res = await fetch(path, init);
    if (res.ok) return { ok: true, election: (await res.json()) as ManagerElection };
    const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
    return { ok: false, code: body?.error?.code ?? `HTTP_${res.status}` };
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

const put = (body: object): RequestInit => ({
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** GET: your setting and vote, and everyone open to nomination with their votes. */
export function getManagerElection(): Promise<ManagerElectionResult> {
  return send(ELECTION);
}

/** PUT …/open-to-nomination. Turning it off clears the votes for you. */
export function setOpenToNomination(openToNomination: boolean): Promise<ManagerElectionResult> {
  return send(`${ELECTION}/open-to-nomination`, put({ openToNomination }));
}

/** POST …/accept: "Become household manager". MANAGER_ROLE_UNAVAILABLE if someone else got there first. */
export function becomeManager(): Promise<ManagerElectionResult> {
  return send(`${ELECTION}/accept`, { method: "POST" });
}

/** POST …/step-down: the manager steps down, and turns their nomination off. */
export function stepDown(): Promise<ManagerElectionResult> {
  return send(`${ELECTION}/step-down`, { method: "POST" });
}

/** PUT …/vote. null takes your vote back. */
export function voteForManager(nomineeId: string | null): Promise<ManagerElectionResult> {
  return send(`${ELECTION}/vote`, put({ nomineeId }));
}
