import { test, expect } from "@playwright/test";
import { openFile } from "./open";

// The `welcome` block (components/views/Welcome.svelte), a new vault's first Home row: each main function a button that
// runs its command and shows its key, the release's plugins to install, and "Remove this guide" taking its row out.
const H = { "x-kandinsky": "1" };

test("Getting started: a button runs its command and shows its key; removing the guide edits only its row", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: "Wel.page", text: "# welcome, reader\ntitle: Wel\nrows:\n  - [welcome]\n  - [greeting]\n" } });
  const text = () => request.get("/api/file?path=Wel.page", { headers: H }).then((r) => r.json()).then((j) => j.text as string);
  await page.goto("/");
  await openFile(page, "Wel.page");
  const block = page.locator(".kandinsky-pane-page .welcome");
  await expect(block.getByRole("heading", { name: "Getting started" })).toBeVisible();
  await expect(block.locator(".tour")).toBeHidden();
  await block.getByRole("button", { name: "Getting started" }).click();
  await expect(block.locator('[data-command="ui.settings"] .name')).toHaveText("Settings");
  await expect(block.locator('[data-command="ui.palette"] kbd')).not.toBeEmpty();
  // The extension catalogue only loads on demand. A failed request can be retried in place.
  await expect(block.locator(".catalogue")).toHaveJSProperty("open", false);
  let attempts = 0;
  await page.route("**/api/plugins/available", route => ++attempts === 1 ?
    route.fulfill({ status: 503, body: "Offline" }) : route.fulfill({ json: [] }));
  await block.getByText("Optional extensions", { exact: true }).click();
  await block.getByRole("button", { name: "Try again" }).click();
  await expect(block.locator(".faint")).toContainText("Manage optional extensions");
  expect(attempts).toBe(2);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    await block.screenshot({ path: `../target/snip/welcome-${theme}.png` });
    await page.screenshot({ path: `../target/snip/welcome-window-${theme}.png` });
  }

  await block.locator('[data-command="ui.settings"]').click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  await openFile(page, "Wel.page");
  const guide = block.getByRole("button", { name: "Getting started" });
  if (await guide.getAttribute("aria-expanded") === "false") await guide.click();
  await page.locator(".kandinsky-pane-page .welcome").getByRole("button", { name: /Remove this guide/ }).click();
  await expect.poll(text).toBe("# welcome, reader\ntitle: Wel\nrows:\n  - [greeting]\n");
});

test("Recent work distinguishes matching names and reveals more files on demand", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  const paths = ["Work/Plans/Agenda.md", "Home/Plans/Agenda.md", "Books.md", "Travel.md", "Books.md"];
  await request.put("/api/file", { headers: H, data: { path: "RecentGuide.page", text: "title: RecentGuide\nrows:\n  - [{ view: welcome, layout: recent-work }]\n" } });
  await page.route("**/api/recent?*", route => route.fulfill({ json: paths }));
  await page.goto("/");
  await openFile(page, "RecentGuide.page");
  const block = page.locator(".kandinsky-pane-page .recent-work");
  const rows = block.locator(".recent-files button");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Work/Plans");
  await expect(rows.nth(1)).toContainText("Home/Plans");
  await block.getByRole("button", { name: "More recent files" }).press("Enter");
  await expect(rows).toHaveCount(4);
  await expect(rows.last()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(block.getByRole("button", { name: "More recent files" })).toBeFocused();
  await expect(rows).toHaveCount(3);
  await page.keyboard.press("Enter");
  await rows.first().press("End");
  await expect(rows.last()).toBeFocused();
  await expect(rows.last()).toContainText("Travel");
  await page.route("**/api/exists?path=Travel.md", route => route.fulfill({ json: false }));
  await rows.last().press("Enter");
  await page.getByRole("button", { name: "Find file", exact: true }).click();
  await expect(page.getByTestId("palette").locator("input")).toHaveValue("Travel");
  await page.keyboard.press("Escape");
  await block.getByRole("button", { name: "Show fewer" }).click();
  await expect(rows).toHaveCount(3);
  expect(errors).toEqual([]);
});
