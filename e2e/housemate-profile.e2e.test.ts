// SCRUM-63, end to end: a housemate's row on the House tab drops down when they joined, their
// week's progress and their preferred chores, A to Z, and picks up a change to those without a
// refresh. Your own row's "Edit preferences" opens your profile.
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

describe("a housemate's dropdown on the House tab", { tags: ["SCRUM-63"] }, () => {
  it("AC1, AC3, AC4: shows their week and preferred chores A to Z, and their changes without a refresh", async () => {
    const owner = await newPhone(browser);
    await signUp(owner.page, "E2E Host", uniqueEmail("host"));
    await expectHeading(owner.page, "Your household");
    const inviteCode = await createHousehold(owner.page, "E2E Birch St");
    await owner.page.getByRole("button", { name: "Go to household" }).click();
    await expectHeading(owner.page, "E2E Birch St");

    const mate = await newPhone(browser);
    await signUp(mate.page, "E2E Roomie", uniqueEmail("roomie"));
    await expectHeading(mate.page, "Your household");
    expect((await mate.page.request.post("/api/households/join", { data: { inviteCode } })).ok()).toBe(true);
    const preferences = (choreTypes: string[]) =>
      mate.page.request.put("/api/households/current/preferences", { data: { choreTypes, weeklyWorkload: null } });
    expect((await preferences(["yard", "bathroom"])).ok()).toBe(true);

    const household = await (await owner.page.request.get("/api/households/current")).json();
    const roomie = household.members.find((m: { name: string }) => m.name === "E2E Roomie").userId as string;
    const added = await owner.page.request.post("/api/chores", {
      data: { name: "E2E Rake leaves", assigneeId: roomie, dueDate: localToday() },
    });
    expect(added.status()).toBe(201);

    await owner.page.getByRole("button", { name: "House", exact: true }).click();
    await owner.page.getByRole("button", { name: "E2E Roomie" }).click();
    const today = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    await owner.page.getByText(today, { exact: true }).waitFor();
    await owner.page.getByRole("progressbar", { name: "0 of 1 chores done" }).waitFor();
    const list = owner.page.getByRole("list", { name: "E2E Roomie’s preferred chores" });
    await list.getByText("Yard Work").waitFor();
    expect(await list.getByRole("listitem").allTextContents()).toEqual(["Bathroom", "Yard Work"]);

    // AC4: the housemate changes their preferences; the open dropdown follows within one check.
    expect((await preferences(["laundry"])).ok()).toBe(true);
    await list.getByText("Laundry").waitFor({ timeout: 20_000 });
    expect(await list.getByRole("listitem").allTextContents()).toEqual(["Laundry"]);

    // AC3: your own row links to your preferences on your profile.
    await owner.page.getByRole("button", { name: "E2E Host (You)" }).click();
    await owner.page.getByText("You haven’t picked any preferred chores yet.").waitFor();
    await owner.page.getByRole("button", { name: "Set preferences" }).click();
    await owner.page.getByRole("heading", { level: 2, name: "Set chore preferences" }).waitFor();

    await mate.context.close();
    await owner.context.close();
  });
});
