import { test, expect } from "@playwright/test";

// The core's notices on the page (lib/notices.ts): a notice's buttons on its toast, a press posted to the core's
// router (POST /api/notices/action, answered as a press on the system's notification), a later notice of the same id
// replacing the toast, and `withdraw` — by the notice's id or its subject (a task done) — taking it away.
test("a notice's toast shows its buttons, a press reaches the core, and a withdrawal takes it away", async ({ page }) => {
  let toPage: ((m: string) => void) | undefined;
  await page.routeWebSocket("**/api/events", (ws) => {
    const server = ws.connectToServer();
    server.onMessage((m) => ws.send(m));
    toPage = (m) => ws.send(m);
  });
  const pressed: unknown[] = [];
  await page.route("**/api/notices/action", async (r) => { pressed.push(r.request().postDataJSON()); await r.fulfill({ status: 204 }); });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await expect.poll(() => !!toPage).toBe(true);
  const say = (e: object) => toPage!(JSON.stringify(e));

  const subject = "notes/Report.md#^t3f9a";
  say({ type: "notify", title: "Send the report", body: "Due today", source: "plan", id: "plan:t1", open: "notes/Report.md", subject,
    actions: [{ id: "done", label: "Done" }, { id: "kandinsky:snooze:10", label: "Snooze 10 min" }] });
  const t = page.locator(".toast", { hasText: "Send the report" });
  await expect(t.getByRole("button", { name: "Done" })).toBeVisible();
  await expect(t.getByRole("button", { name: "Snooze 10 min" })).toBeVisible();
  await t.hover(); // its time stops while looked at
  await page.screenshot({ path: test.info().outputPath("notice-toast-light.png") });
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await page.screenshot({ path: test.info().outputPath("notice-toast-dark.png") });

  await t.getByRole("button", { name: "Snooze 10 min" }).click();
  await expect.poll(() => pressed).toEqual([{ action: "kandinsky:snooze:10", source: "plan", notice: "plan:t1", open: "notes/Report.md" }]);
  await expect(t).toHaveCount(0, { timeout: 2000 }); // a press closes it

  // the same id again replaces it in place; the task done withdraws it by its subject
  say({ type: "notify", title: "Send the report", body: "Due in 1 h", id: "plan:t1", subject, actions: [{ id: "done", label: "Done" }] });
  say({ type: "notify", title: "Send the report", body: "Due now", id: "plan:t1", subject, actions: [{ id: "done", label: "Done" }] });
  await expect(page.locator(".toast", { hasText: "Send the report" })).toHaveCount(1);
  await expect(page.locator(".toast", { hasText: "Send the report" })).toContainText("Due now");
  say({ type: "notify", title: "3 new mails", id: "mail:inbox" });
  say({ type: "withdraw", id: subject });
  await expect(page.locator(".toast", { hasText: "Send the report" })).toHaveCount(0);
  await expect(page.locator(".toast", { hasText: "3 new mails" })).toBeVisible();
  say({ type: "withdraw", id: "mail:inbox" });
  await expect(page.locator(".toast", { hasText: "3 new mails" })).toHaveCount(0);
});

test("an action in Notifications runs once and never dismisses a newer update", async ({ page }) => {
  let deliver: ((notice: object) => void) | undefined;
  await page.routeWebSocket("**/api/events", ws => {
    const server = ws.connectToServer();
    server.onMessage(m => ws.send(m));
    deliver = n => ws.send(JSON.stringify({ type: "notify", ...n }));
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let requests = 0;
  await page.route("**/api/notices/action", async route => {
    ++requests;
    await gate;
    await route.fulfill({ status: 204 });
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await expect.poll(() => !!deliver).toBe(true);
  const notice = { id: "reading:42", title: "Reading list", actions: [{ id: "done", label: "Done" }] };
  deliver!({ ...notice, body: "First draft" });
  const popups = page.locator(".toast", { hasText: notice.title });
  await expect(popups).toContainText("First draft");
  await page.getByRole("button", { name: "More tools", exact: true }).click();
  const notifications = page.getByRole("menuitem", { name: "Notifications", exact: true });
  await expect(notifications).toHaveAccessibleDescription(/^[1-9]\d* items?$/);
  await notifications.click();
  const row = page.getByTestId("notifications-modal").locator(".notice-row.live", { hasText: notice.title });
  const action = row.getByRole("button", { name: "Done", exact: true });
  const completed = page.waitForResponse("**/api/notices/action");
  try {
    await action.click();
    await expect(action).toBeDisabled();
    await expect(popups).toHaveCount(0);
    deliver!({ ...notice, body: "Second draft" });
    await expect(row).toContainText("Second draft");
  } finally { release(); }
  await completed;
  await expect(action).toBeEnabled();
  await expect(popups).toContainText("Second draft");
  await row.getByRole("button", { name: "Dismiss notice" }).click();
  await expect(row).toHaveCount(0);
  await expect(popups).toHaveCount(0);
  expect(requests).toBe(1);
});

test("error details have a single copy action with a manual fallback", async ({ page }) => {
  let deliver: (() => void) | undefined;
  await page.routeWebSocket("**/api/events", ws => {
    const server = ws.connectToServer();
    server.onMessage(m => ws.send(m));
    deliver = () => ws.send(JSON.stringify({ type: "notify", level: "failure", title: "Copy test", body: "Original error" }));
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { value: undefined }); });
  await expect.poll(() => !!deliver).toBe(true);
  deliver!();
  const popup = page.locator(".toast", { hasText: "Copy test" });
  await popup.getByRole("button", { name: /Copy/ }).click();
  await expect(popup.getByRole("textbox")).toHaveValue("Copy test\nOriginal error");
});
