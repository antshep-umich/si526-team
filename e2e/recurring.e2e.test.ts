// SCRUM-104 recurring chores, end to end: a weekly chore marked done brings next week's, and
// undoing takes it away. Deleting a chore from Edit chore (the household manager's).
import type { Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHousehold, expectHeading, launchBrowser, newPhone, signUp, uniqueEmail } from "./helpers.js";

let browser: Browser;
beforeAll(async () => {
  browser = await launchBrowser();
});
afterAll(async () => {
  await browser.close();
});

/** A day on this machine (the browser's too), as "YYYY-MM-DD", `days` from today. */
function localDay(days = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

describe("recurring chores", { tags: ["SCRUM-104"] }, () => {
  it("AC2, AC3, AC6: a weekly chore shows it repeats; done brings next week's, undo takes it away", async () => {
    const { context, page } = await newPhone(browser);
    await signUp(page, "E2E Repeater", uniqueEmail("repeater"));
    await expectHeading(page, "Your household");
    await createHousehold(page, "E2E Cedar St");
    await page.getByRole("button", { name: "Go to household" }).click();
    await expectHeading(page, "E2E Cedar St");
    const me = (await (await page.request.get("/api/households/current")).json()).members[0].userId as string;
    const added = await page.request.post("/api/chores", {
      data: { name: "E2E Water ferns", assigneeId: me, dueDate: localDay(), repeat: "weekly" },
    });
    expect(added.status()).toBe(201);

    await page.reload();
    await page.getByText(/Repeats weekly/).first().waitFor();
    await page.getByRole("checkbox", { name: "Mark E2E Water ferns done" }).click();

    const open = async () => {
      const chores = (await (await page.request.get(`/api/chores?since=${localDay()}`)).json()).chores;
      return chores.filter((c: { completedAt: string | null }) => !c.completedAt).map((c: { dueDate: string }) => c.dueDate);
    };
    await expect.poll(open).toEqual([localDay(7)]);

    // The done one is under "Done (1)".
    await page.getByRole("button", { name: /^Done \(1\)/ }).click();
    await page.getByRole("checkbox", { name: "Mark E2E Water ferns not done" }).click();
    await expect.poll(open).toEqual([localDay()]);
    await context.close();
  });
});

describe("deleting a chore", () => {
  it("the household manager deletes one from Edit chore, after confirming", async () => {
    const { context, page } = await newPhone(browser);
    await signUp(page, "E2E Tidier", uniqueEmail("tidier"));
    await expectHeading(page, "Your household");
    await createHousehold(page, "E2E Spruce St");
    await page.getByRole("button", { name: "Go to household" }).click();
    await expectHeading(page, "E2E Spruce St");
    const me = (await (await page.request.get("/api/households/current")).json()).members[0].userId as string;
    await page.request.post("/api/chores", { data: { name: "E2E Polish silver", assigneeId: me, dueDate: localDay(1) } });

    await page.reload();
    await page.getByRole("button", { name: "E2E Polish silver" }).click();
    await page.getByRole("button", { name: "Edit E2E Polish silver" }).click();
    await expectHeading(page, "Edit chore");
    await page.getByRole("button", { name: "Delete chore" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();

    await expectHeading(page, "E2E Spruce St");
    await page.getByRole("button", { name: "E2E Polish silver" }).waitFor({ state: "detached" });
    const chores = (await (await page.request.get(`/api/chores?since=${localDay()}`)).json()).chores;
    expect(chores).toEqual([]);
    await context.close();
  });
});
