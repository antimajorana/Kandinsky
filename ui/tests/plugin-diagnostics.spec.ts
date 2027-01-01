import { expect, test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WS } from "../playwright.config";
import { runCommand } from "./open";

const dir = join(WS, ".kandinsky/plugins/diagnostics-probe");
const init = join(WS, ".kandinsky/init.js");
let previous: Buffer | undefined;

test.beforeAll(() => {
  previous = existsSync(init) ? readFileSync(init) : undefined;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "plugin.toml"), 'title = "Diagnostics probe"\n');
  writeFileSync(join(dir, "main.js"), 'export function register() { document.documentElement.dataset.probeMain = "ran"; }\n');
  writeFileSync(join(dir, "view.js"), `export default function mount(host, k) {
    k.pane.setDirty(true);
    const fail = document.createElement("button");
    fail.textContent = "Fail probe saves";
    fail.onclick = () => k.pane.onSave(async () => { throw new Error("Probe write failed"); });
    host.append("Unsaved probe", fail);
  }\n`);
  writeFileSync(init, 'export function register() { document.documentElement.dataset.probeInit = "ran"; }\n');
});
test.afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  if (previous) writeFileSync(init, previous);
  else rmSync(init, { force: true });
});

async function extensions(page: Page) {
  await page.route("**/api/plugins/available", route => route.fulfill({ json: [] }));
  await page.keyboard.press("Meta+,");
  await page.getByRole("navigation", { name: "Settings pages" }).getByRole("button", { name: /^Extensions/ }).first().click();
  return page.getByRole("button", { name: "Pause UI plugins…" });
}

test("diagnostic startup skips UI scripts, preserves open requests and can resume normally", async ({ page }) => {
  const scripts: string[] = [];
  page.on("request", r => { if (r.url().includes("/plugin-files/") && r.resourceType() === "script") scripts.push(r.url()); });
  await page.goto("/?safe=1&open=notes%2Fpaste.md&source=diagnostics");
  await expect(page.locator('.live-cm[data-note="notes/paste.md"] .cm-content')).toBeEditable();
  await expect(page.locator("html[data-plugins-started]")).toHaveCount(1);
  const banner = page.getByRole("region", { name: "Plugin diagnostics" });
  await expect(banner).toContainText("Server helpers can still run.");
  await expect(page).toHaveURL(/\?safe=1&source=diagnostics$/);
  expect(scripts).toEqual([]);
  await banner.getByRole("button", { name: "Resume UI plugins" }).click();
  await page.getByRole("button", { name: "Reload window" }).click();
  await expect(page).toHaveURL(/\?source=diagnostics$/);
  await expect(banner).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-probe-main", "ran");
  await expect(page.locator("html")).toHaveAttribute("data-probe-init", "ran");
});

test("pausing is optional, keeps plugin preferences and protects unsent captures", async ({ page, request }) => {
  const preferences = async () => (await (await request.get("/api/config", { headers: { "x-kandinsky": "1" } })).json()).config.plugins;
  const before = await preferences();
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-probe-init", "ran");
  const pause = await extensions(page);
  await pause.click();
  await page.getByRole("dialog", { name: "Pause UI plugins?" }).getByRole("button", { name: "Cancel" }).click();
  await expect(pause).toBeVisible();
  await pause.click();
  await page.getByRole("button", { name: "Reload window" }).click();
  await expect(page).toHaveURL(/\?safe=1$/);
  await expect(page.locator("html[data-plugins-started]")).toHaveCount(1);
  await expect(page.locator("html[data-probe-init], html[data-probe-main]")).toHaveCount(0);
  expect(await preferences()).toEqual(before);
  const capture = page.getByTestId("capture");
  await capture.fill("Keep this thought");
  await page.getByRole("button", { name: "Resume UI plugins", exact: true }).click();
  await expect(page.getByText("Send or clear your unfinished capture first.")).toBeVisible();
  await expect(capture).toHaveValue("Keep this thought");
  await expect(page).toHaveURL(/\?safe=1$/);
});

test("an unsaved plugin pane prevents a diagnostic reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-probe-init", "ran");
  await runCommand(page, "Diagnostics probe", "Diagnostics probe");
  await expect(page.getByText("Unsaved probe")).toBeVisible();
  await (await extensions(page)).click();
  await expect(page.getByText("Save your open tabs first.")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Pause UI plugins?" })).toHaveCount(0);
});

test("manual reload keeps a dirty plugin pane open if it has no saver or saving fails", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-probe-init", "ran");
  await runCommand(page, "Diagnostics probe", "Diagnostics probe");
  const fail = page.getByRole("button", { name: "Fail probe saves" });
  await expect(fail).toBeVisible();
  await runCommand(page, "Reload the interface", "Reload the interface");
  await expect(page.getByText("Save your open tabs first.")).toBeVisible();
  await fail.click();
  await runCommand(page, "Reload the interface", "Reload the interface");
  await expect(page.locator(".toast").filter({ hasText: "Reload paused" }).filter({ hasText: "Probe write failed" })).toBeVisible();
  await expect(fail).toBeVisible();
});

test("an automatic update guards unsent work once per build and still allows manual reload", async ({ page }) => {
  await page.clock.install();
  let polls = 0;
  await page.route("**/api/ui/build", route => route.fulfill({ json: { build: ++polls === 1 ? "before" : "after", terminals_survive: true } }));
  await page.goto("/");
  const capture = page.getByTestId("capture");
  await capture.fill("Keep during update");
  await expect.poll(() => polls).toBe(1);
  await page.clock.fastForward(16_000);
  const retry = page.getByRole("button", { name: "Retry reload" });
  await expect(retry).toBeVisible();
  await expect(capture).toHaveValue("Keep during update");
  await page.clock.fastForward(16_000);
  await expect.poll(() => polls).toBeGreaterThan(2);
  await expect(retry).toHaveCount(0);
  await expect(capture).toHaveValue("Keep during update");
  await capture.fill("");
  const reloaded = page.waitForRequest(r => r.isNavigationRequest() && r.frame() === page.mainFrame());
  await runCommand(page, "Reload the interface", "Reload the interface");
  await reloaded;
  await expect(page.locator("html")).toHaveAttribute("data-probe-init", "ran");
});
test("a missing module after an update leaves unsent work on screen", async ({page}) => {
  await page.goto("/");
  const capture = page.getByTestId("capture");
  await capture.fill("Finish this first");
  await page.evaluate(() => window.dispatchEvent(new Event("vite:preloadError", {cancelable: true})));
  await expect(page.getByText("Send or clear your unfinished capture first.")).toBeVisible();
  await expect(capture).toHaveValue("Finish this first");
});
