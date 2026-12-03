// SCRUM-104 recurring chores and deleting a chore (/api/chores), through the whole app with
// in-memory models.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { SessionResolver } from "../middleware/session.js";
import { db } from "../test/fakeModels.js";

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
  patch: (path: string, body?: object) => request(app).patch(path).set("x-test-user", user).send(body),
  delete: (path: string) => request(app).delete(path).set("x-test-user", user),
});

const chore = { name: "Water plants", assigneeId: "ben", dueDate: "2026-12-04", repeat: "weekly" };

/** Ana owns the household and manages chores; Ben lives there too. */
beforeEach(async () => {
  db.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
  const created = await as("ana").post("/api/households", { name: "Maple St House", managementStyle: "owner" });
  await as("ben").post("/api/households/join", { inviteCode: created.body.inviteCode });
});

describe("Recurring chores over the API", { tags: ["SCRUM-104"] }, () => {
  it("AC2: a chore is saved with how often it repeats, and edited", async () => {
    const added = await as("ben").post("/api/chores", chore);
    expect(added.status).toBe(201);
    expect(added.body.repeat).toBe("weekly");

    const edited = await as("ana").patch(`/api/chores/${added.body.id}`, { ...chore, repeat: "none" });
    expect(edited.body.repeat).toBeNull();
  });

  it("AC3: marking it done adds the next one", async () => {
    const added = await as("ana").post("/api/chores", chore);
    await as("ben").post(`/api/chores/${added.body.id}/complete`);

    const list = (await as("ben").get("/api/chores?since=2026-12-01")).body.chores;
    expect(list.filter((c: { completedAt: string | null }) => !c.completedAt)).toEqual([
      expect.objectContaining({ name: "Water plants", dueDate: "2026-12-11", repeat: "weekly" }),
    ]);
  });

  it("refuses a repeat that isn't one of the options", async () => {
    const res = await as("ana").post("/api/chores", { ...chore, repeat: "yearly" });
    expect(res.status).toBe(422);
  });
});

describe("DELETE /api/chores/:id", () => {
  it("deletes the chore for the household manager: 204", async () => {
    const added = await as("ben").post("/api/chores", chore);

    expect((await as("ben").delete(`/api/chores/${added.body.id}`)).status).toBe(403);
    const res = await as("ana").delete(`/api/chores/${added.body.id}`);

    expect(res.status).toBe(204);
    expect((await as("ana").get(`/api/chores/${added.body.id}`)).status).toBe(404);
  });

  it("answers 404 for a chore that isn't there", async () => {
    const res = await as("ana").delete("/api/chores/00000000-0000-4000-9000-000000000099");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("CHORE_NOT_FOUND");
  });
});
