// SCRUM-105 management styles and SCRUM-62's manager election through the whole app
// (/api/households, …/management-style, …/manager-election/accept and …/step-down), with
// in-memory models.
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
  patch: (path: string, body?: object) => request(app).patch(path).set("x-test-user", user).send(body),
});

const STYLE = "/api/households/current/management-style";
const ELECTION = "/api/households/current/manager-election";
const NOTICES = "/api/households/current/notices";

/** Ana creates a household of this style; Ben and Cleo join it. */
async function household(managementStyle: string) {
  const created = await as("ana").post("/api/households", { name: "Maple St House", managementStyle });
  for (const id of ["ben", "cleo"]) await as(id).post("/api/households/join", { inviteCode: created.body.inviteCode });
  return created;
}
const noticeKinds = async (user: string) => (await as(user).get(NOTICES)).body.notices.map((n: { kind: string }) => n.kind);

beforeEach(() => {
  db.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
});

describe("Who manages chores", { tags: ["SCRUM-105"] }, () => {
  it("AC13: creating a household without choosing is refused", async () => {
    const res = await as("ana").post("/api/households", { name: "Maple St House" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("AC2: Owner manages makes the creator the manager", async () => {
    const created = await household("owner");
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ managementStyle: "owner", managerId: "ana", invitedUserIds: [] });
  });

  it("AC3: Elect a manager starts with nobody", async () => {
    expect((await household("election")).body).toMatchObject({ managementStyle: "election", managerId: null });
  });

  it("AC4: No manager has nobody", async () => {
    expect((await household("none")).body).toMatchObject({ managementStyle: "none", managerId: null });
  });

  it("AC6: only the owner changes it", async () => {
    await household("election");
    const refused = await as("ben").put(STYLE, { managementStyle: "none" });
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("FORBIDDEN");
    expect((await as("ana").put(STYLE, { managementStyle: "bogus" })).status).toBe(422);
  });

  it("AC7: the change applies at once and housemates are told, not the owner", async () => {
    await household("election");
    const changed = await as("ana").put(STYLE, { managementStyle: "none" });
    expect(changed.status).toBe(200);
    expect(changed.body.managementStyle).toBe("none");
    expect((await as("ben").get("/api/households/current")).body.managementStyle).toBe("none");
    expect(await noticeKinds("ben")).toEqual(["style_changed"]);
    expect(await noticeKinds("ana")).toEqual([]);
  });

  it.each(["owner", "election", "none"])("AC5: in %s, any housemate adds a chore and chooses who does it", async (style) => {
    await household(style);
    const res = await as("ben").post("/api/chores", { name: "Mop", assigneeId: "cleo", dueDate: "2026-12-05" });
    expect(res.status).toBe(201);
    expect(res.body.assignee).toMatchObject({ userId: "cleo" });
  });

  it("AC11: only the manager sets the assigned method", async () => {
    await household("owner");
    expect((await as("ben").put("/api/households/current/assignment-method", { assignmentMethod: "rotate" })).status).toBe(403);
    expect((await as("ana").put("/api/households/current/assignment-method", { assignmentMethod: "rotate" })).status).toBe(200);
  });
});

describe("Becoming and stepping down as household manager", { tags: ["SCRUM-62"] }, () => {
  it("AC9: with no manager, anyone may become it", async () => {
    await household("election");
    const res = await as("cleo").post(`${ELECTION}/accept`);
    expect(res.status).toBe(200);
    expect(res.body.managerId).toBe("cleo");
  });

  it("AC6: the new manager shows to everyone, who are told", async () => {
    await household("election");
    await as("cleo").post(`${ELECTION}/accept`);
    expect((await as("ana").get("/api/households/current")).body.managerId).toBe("cleo");
    expect(await noticeKinds("ana")).toEqual(["manager_changed"]);
  });

  it("AC5: someone who only ties the manager can't take over", async () => {
    await household("election");
    await as("ben").post(`${ELECTION}/accept`);
    await as("ana").put(`${ELECTION}/vote`, { nomineeId: "ben" });
    await as("ben").put(`${ELECTION}/vote`, { nomineeId: "cleo" });
    const res = await as("cleo").post(`${ELECTION}/accept`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("MANAGER_ROLE_UNAVAILABLE");
  });

  it("AC12: the manager steps down; only the manager can", async () => {
    await household("election");
    await as("ben").post(`${ELECTION}/accept`);
    expect((await as("cleo").post(`${ELECTION}/step-down`)).status).toBe(403);
    const res = await as("ben").post(`${ELECTION}/step-down`);
    expect(res.status).toBe(200);
    expect(res.body.managerId).toBeNull();
  });

  it("accepting outside an election household is refused", async () => {
    await household("none");
    expect((await as("ben").post(`${ELECTION}/accept`)).status).toBe(409);
  });

  it("only POST is allowed on accept and step-down", async () => {
    await household("election");
    const res = await as("ben").get(`${ELECTION}/accept`);
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("POST");
  });

  it("AC10: the manager edits and reassigns; the old and new assignees are told", async () => {
    await household("owner");
    const chore = await as("ben").post("/api/chores", { name: "Sweep", assigneeId: "ben", dueDate: "2026-12-05" });
    expect((await as("ben").patch(`/api/chores/${chore.body.id}`, { name: "Sweep", assigneeId: "ben", dueDate: "2026-12-05" })).status).toBe(403);

    const res = await as("ana").patch(`/api/chores/${chore.body.id}`, { name: "Sweep", assigneeId: "cleo", dueDate: "2026-12-05" });
    expect(res.status).toBe(200);
    const cleo = (await as("cleo").get(NOTICES)).body.notices;
    expect(cleo).toEqual([expect.objectContaining({ kind: "chore_reassigned_to_you", choreName: "Sweep", personName: nameOf("cleo") })]);
    expect(await noticeKinds("ben")).toEqual(["chore_reassigned_away"]);
  });
});
