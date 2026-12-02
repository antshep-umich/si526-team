// SCRUM-105 and SCRUM-62, end to end: a household created to elect its manager; a housemate
// votes for the creator, who sees the invitation on the House tab and becomes manager; the
// housemate then sees the chip, and no pencil on a chore they added.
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

/** Today on this machine (the browser's too), as "YYYY-MM-DD". */
function localToday(): string {
  const date = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

describe("creating a household that elects its manager", { tags: ["SCRUM-105"] }, () => {
  it("AC3: starts with no manager, and its profiles have the election", async () => {
    const { context, page } = await newPhone(browser);
    await signUp(page, "E2E Elector", uniqueEmail("elector"));
    await expectHeading(page, "Your household");
    await createHousehold(page, "E2E Poplar St", "Elect a manager");
    await page.getByRole("button", { name: "Go to household" }).click();
    await expectHeading(page, "E2E Poplar St");

    const household = await (await page.request.get("/api/households/current")).json();
    expect(household).toMatchObject({ managementStyle: "election", managerId: null });

    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: "My profile" }).click();
    await page.getByRole("heading", { name: "Household manager" }).waitFor();
    await page.getByRole("button", { name: /^Your vote/ }).waitFor();
    await context.close();
  });
});

describe("electing a household manager", { tags: ["SCRUM-62"] }, () => {
  it("AC3, AC6, AC11: the creator, voted for, becomes manager; the housemate sees the chip and can't edit", async () => {
    const owner = await newPhone(browser);
    await signUp(owner.page, "E2E Candidate", uniqueEmail("candidate"));
    await expectHeading(owner.page, "Your household");
    const inviteCode = await createHousehold(owner.page, "E2E Aspen St", "Elect a manager");
    await owner.page.getByRole("button", { name: "Go to household" }).click();
    await expectHeading(owner.page, "E2E Aspen St");

    const mate = await newPhone(browser);
    await signUp(mate.page, "E2E Voter", uniqueEmail("voter"));
    await expectHeading(mate.page, "Your household");
    expect((await mate.page.request.post("/api/households/join", { data: { inviteCode } })).ok()).toBe(true);
    const household = await (await mate.page.request.get("/api/households/current")).json();
    const candidate = household.members.find((m: { name: string }) => m.name === "E2E Candidate").userId as string;
    expect(
      (await mate.page.request.put("/api/households/current/manager-election/vote", { data: { nomineeId: candidate } })).ok(),
    ).toBe(true);
    const added = await mate.page.request.post("/api/chores", {
      data: { name: "E2E Water plants", assigneeId: candidate, dueDate: localToday() },
    });
    expect(added.status()).toBe(201);

    // AC3: the candidate sees the invitation on the House tab and accepts (AC6).
    await owner.page.getByRole("button", { name: "House", exact: true }).click();
    const card = owner.page.getByRole("region", { name: "Household manager" });
    await card.getByText("You have the most votes").waitFor();
    await card.getByRole("button", { name: "Become household manager" }).click();
    await card.getByRole("button", { name: "Step down" }).waitFor();

    // The housemate sees the new manager with the chip on the House tab.
    await mate.page.reload();
    await mate.page.getByRole("button", { name: "House", exact: true }).click();
    await mate.page.getByRole("list").getByText("Household manager").waitFor({ timeout: 30_000 });

    // AC11: the housemate, who isn't the manager, gets no pencil on the chore they added.
    await mate.page.getByRole("button", { name: "Chores", exact: true }).click();
    await mate.page.getByRole("button", { name: "E2E Water plants" }).click();
    await mate.page.getByText("Chore Details:").waitFor();
    expect(await mate.page.getByRole("button", { name: "Edit E2E Water plants" }).count()).toBe(0);

    await mate.context.close();
    await owner.context.close();
  });
});
