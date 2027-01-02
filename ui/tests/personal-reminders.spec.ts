import { test, expect, type Page } from "@playwright/test";
import { localMinute } from "../src/lib/local-day";
import { runCommand } from "./open";

const now = new Date(2026, 6, 1, 10, 0);

test("calendar reminder opt-out is respected before the first search", async ({page}) => {
  const requests: string[] = [];
  page.on("request", r => {
    const url = new URL(r.url());
    if (url.pathname === "/api/search" && url.searchParams.get("lane") === "reminders") requests.push(url.pathname);
  });
  await page.route("**/api/config", async route => {
    const res = await route.fetch();
    const data = await res.json();
    data.config.notifications.calendar_reminders = false;
    await route.fulfill({ response:res, json:data });
  });
  await page.clock.install({time:now});
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.clock.fastForward(61_000);
  expect(requests).toEqual([]);
});

async function openReminders(page: Page) {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await runCommand(page, "Reminders: add", "Reminders: add");
  return page.getByRole("region", { name: "Personal reminders" });
}

async function setHidden(page: Page, hidden: boolean) {
  // Headless tabs may all be visible, so drive the same event a minimized window sends.
  await page.evaluate(hidden => {
    Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test("a hidden window waits to alert and the due count outlives the toast", async ({ page }) => {
  await page.clock.install({ time: now });
  const panel = await openReminders(page);
  const modal = page.getByTestId("notifications-modal");
  const tab = modal.getByRole("button", { name: /^Reminders/ });
  const toast = page.locator(".toast").filter({ hasText: "Collect parcel" });
  await panel.getByLabel("Reminder title").fill("Collect parcel");
  await panel.getByLabel("Remind me at").fill(localMinute(new Date(+now + 120000)));
  await panel.getByText("Add reminder").click();
  await expect(panel.getByText("Collect parcel")).toBeVisible();
  await setHidden(page, true);
  await page.clock.fastForward(180000);
  await expect(toast).toHaveCount(0);
  await expect(panel.getByText("Done")).toHaveCount(0);
  await setHidden(page, false);
  await expect(toast).toHaveCount(1);
  await expect(tab).toContainText("1 due");
  await page.clock.fastForward(35000);
  await expect(toast).toHaveCount(0);
  await expect(tab).toContainText("1 due");
  await modal.getByRole("button", { name: /^All\b/ }).click();
  await expect(modal.getByRole("region", { name: "Due reminders" })).toContainText("1 reminder due");
  await modal.getByRole("button", { name: "Review reminders" }).click();
  await panel.getByText("Done").click();
  await expect(tab).not.toContainText("due");
  await expect(panel.getByText("Collect parcel")).toHaveCount(0);
});

test("a stale form cannot overwrite or restore another window's reminder without Web Locks", async ({ page, context }) => {
  const first = await openReminders(page);
  await page.evaluate(() => { Object.defineProperty(navigator, "locks", { value: undefined }); });
  await first.getByLabel("Reminder title").fill("Water plants");
  await first.getByText("Add reminder").click();
  await first.getByText("Reschedule").click();
  await first.getByLabel("Reminder title").fill("Check soil");
  const second = await openReminders(await context.newPage());
  await second.getByText("Reschedule").click();
  await second.getByLabel("Repeat reminder").selectOption("weekly");
  await second.getByText("Save changes").click();
  await expect(first.locator(".item")).toContainText("weekly");
  await first.getByText("Save changes").click();
  await expect(first.getByRole("alert")).toContainText("reminder changed");
  await expect(first.getByLabel("Reminder title")).toHaveValue("Check soil");
  await expect(second.getByText("Water plants")).toBeVisible();
  await first.getByText("Reschedule", { exact: true }).click();
  await expect(first.getByLabel("Repeat reminder")).toHaveValue("weekly");
  await second.getByText("Remove", { exact: true }).click();
  await expect(first.getByText("Water plants")).toHaveCount(0);
  await first.getByText("Save changes").click();
  await expect(first.getByRole("alert")).toContainText("reminder was removed");
  await expect(second.getByText("Water plants")).toHaveCount(0);
});

test("adding reminders in two windows keeps both", async ({ page, context }) => {
  const first = await openReminders(page);
  const second = await openReminders(await context.newPage());
  await first.getByLabel("Reminder title").fill("Return books");
  await second.getByLabel("Reminder title").fill("Buy bread");
  await Promise.all([first, second].map(panel => panel.getByText("Add reminder").click()));
  for (const panel of [first, second]) {
    await expect(panel.getByText("Return books")).toBeVisible();
    await expect(panel.getByText("Buy bread")).toBeVisible();
  }
});
