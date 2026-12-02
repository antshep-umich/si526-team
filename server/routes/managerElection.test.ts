// SCRUM-62 household manager election, first part: nominations and votes
// (/api/households/current/manager-election), through the whole app with in-memory models.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { SessionResolver } from "../middleware/session.js";
import { db, nameOf } from "../test/fakeModels.js";

vi.mock("../models/households.js", () => import("../test/fakeModels.js"));
vi.mock("../models/memberships.js", () => import("../test/fakeModels.js"));
vi.mock("../models/chores.js", () => import("../test/fakeModels.js"));
vi.mock("../models/notices.js", () => import("../test/fakeModels.js"));

const session: SessionResolver = (req) => {
  const id = req.get("x-test-user");
  return id ? { id } : null;
};
const app = createApp({ getSessionUser: session });
const as = (user: string) => ({
  get: (path: string) => request(app).get(path).set("x-test-user", user),
  post: (path: string, body?: object) => request(app).post(path).set("x-test-user", user).send(body),
  put: (path: string, body?: object) => request(app).put(path).set("x-test-user", user).send(body),
  delete: (path: string) => request(app).delete(path).set("x-test-user", user),
});

const ELECTION = "/api/households/current/manager-election";
const OPEN = `${ELECTION}/open-to-nomination`;
const VOTE = `${ELECTION}/vote`;

const nominee = (userId: string, votes: number) => ({ userId, name: nameOf(userId), votes });

/** Ana owns the household; Ben and Cleo join it. Dan has a household of his own. */
beforeEach(async () => {
  db.reset();
  const created = await as("ana").post("/api/households", { name: "Maple St House", managementStyle: "election" });
  await as("ben").post("/api/households/join", { inviteCode: created.body.inviteCode });
  await as("cleo").post("/api/households/join", { inviteCode: created.body.inviteCode });
  await as("dan").post("/api/households", { name: "Elm St House", managementStyle: "election" });
});

describe("Nominating a household manager", { tags: ["SCRUM-62"] }, () => {
  it("AC1: lists the housemates open to nomination, saves one vote per person, and lets them change it", async () => {
    await as("cleo").put(OPEN, { openToNomination: false });

    const before = await as("ana").get(ELECTION);
    expect(before.status).toBe(200);
    expect(before.body).toEqual({
      managementStyle: "election",
      managerId: null,
      invitedUserIds: [],
      openToNomination: true,
      myVote: null,
      nominees: [nominee("ana", 0), nominee("ben", 0)],
    });

    const voted = await as("ana").put(VOTE, { nomineeId: "ben" });
    expect(voted.status).toBe(200);
    expect(voted.body.myVote).toBe("ben");
    expect(voted.body.nominees).toEqual([nominee("ana", 0), nominee("ben", 1)]);

    // Changing the vote moves it; it never counts twice.
    await as("cleo").put(OPEN, { openToNomination: true });
    const changed = await as("ana").put(VOTE, { nomineeId: "cleo" });
    expect(changed.body.myVote).toBe("cleo");
    expect(changed.body.nominees).toEqual([nominee("ana", 0), nominee("ben", 0), nominee("cleo", 1)]);

    // Housemates see the same counts, and their own vote.
    const ben = (await as("ben").get(ELECTION)).body;
    expect(ben.myVote).toBeNull();
    expect(ben.nominees).toEqual(changed.body.nominees);
  });

  it("AC1: a vote can be taken back", async () => {
    await as("ana").put(VOTE, { nomineeId: "ben" });

    const res = await as("ana").put(VOTE, { nomineeId: null });

    expect(res.status).toBe(200);
    expect(res.body.myVote).toBeNull();
    expect(res.body.nominees.find((n: { userId: string }) => n.userId === "ben").votes).toBe(0);
  });

  it("AC2: turning off Open to nomination removes the user from the list and clears the votes for them", async () => {
    await as("ana").put(VOTE, { nomineeId: "ben" });
    await as("cleo").put(VOTE, { nomineeId: "ben" });

    const res = await as("ben").put(OPEN, { openToNomination: false });

    expect(res.status).toBe(200);
    expect(res.body.openToNomination).toBe(false);
    expect(res.body.nominees.map((n: { userId: string }) => n.userId)).toEqual(["ana", "cleo"]);
    expect((await as("ana").get(ELECTION)).body.myVote).toBeNull();
    expect((await as("cleo").get(ELECTION)).body.myVote).toBeNull();

    // Turning it back on doesn't bring the old votes back.
    const back = await as("ben").put(OPEN, { openToNomination: true });
    expect(back.body.nominees).toContainEqual(nominee("ben", 0));
  });

  it("AC2: turning it off keeps the user's own vote", async () => {
    await as("ben").put(VOTE, { nomineeId: "cleo" });

    const res = await as("ben").put(OPEN, { openToNomination: false });

    expect(res.body.myVote).toBe("cleo");
  });
});

describe("Nomination rules", () => {
  it("clears votes for a member who leaves the household (SCRUM-75)", async () => {
    await as("ana").put(VOTE, { nomineeId: "ben" });

    await as("ben").delete("/api/households/current/membership");

    const ana = (await as("ana").get(ELECTION)).body;
    expect(ana.myVote).toBeNull();
    expect(ana.nominees).toEqual([nominee("ana", 0), nominee("cleo", 0)]);
  });

  it("drops the vote of a member who leaves", async () => {
    await as("ben").put(VOTE, { nomineeId: "cleo" });

    await as("ben").delete("/api/households/current/membership");

    expect((await as("ana").get(ELECTION)).body.nominees).toContainEqual(nominee("cleo", 0));
  });

  it.each([
    ["yourself", "ana", "NOMINEE_NOT_AVAILABLE"],
    ["someone in another household", "dan", "NOMINEE_NOT_AVAILABLE"],
    ["someone who isn't a member anywhere", "zed", "NOMINEE_NOT_AVAILABLE"],
    ["an empty id", "", "VALIDATION_ERROR"],
    ["a number", 7, "VALIDATION_ERROR"],
  ])("rejects a vote for %s with 422", async (_label, nomineeId, code) => {
    const res = await as("ana").put(VOTE, { nomineeId });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe(code);
    expect((await as("ana").get(ELECTION)).body.myVote).toBeNull();
  });

  it("rejects a vote for a housemate who isn't open to nomination", async () => {
    await as("ben").put(OPEN, { openToNomination: false });

    const res = await as("ana").put(VOTE, { nomineeId: "ben" });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("NOMINEE_NOT_AVAILABLE");
  });

  it("rejects a vote with no nomineeId, and a setting that isn't true or false", async () => {
    expect((await as("ana").put(VOTE, {})).status).toBe(422);
    expect((await as("ana").put(OPEN, { openToNomination: "no" })).status).toBe(422);
  });

  it("answers 404 for someone without a household and 405 for other methods", async () => {
    expect((await as("eve").get(ELECTION)).status).toBe(404);
    const res = await as("ana").post(VOTE, {});
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("PUT");
  });
});
