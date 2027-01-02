import { test, expect } from "@playwright/test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { WS } from "../playwright.config";

// A brand-new user's first start (docs/guides/FIRST-RUN.md): a core with an empty HOME — no vault list, no settings, no
// secrets, no KANDINSKY_* variables but the two that keep tests off the desktop — serving a folder that is not a vault yet.
const BASE = `${WS}-firstrun`;
const HOME = join(BASE, "home");
const VAULT = join(HOME, "Notes");
const PORT = 7743;
const KANDINSKY = process.env.KANDINSKY_SERVER_CMD ?? fileURLToPath(new URL(process.platform === "win32" ? "../../target/debug/kandinsky.exe" : "../../target/debug/kandinsky", import.meta.url));
const env = {
  PATH: process.env.PATH ?? "/usr/bin:/bin", HOME, USERPROFILE: HOME, LANG: "C.UTF-8",
  XDG_CONFIG_HOME: join(HOME, ".config"), XDG_DATA_HOME: join(HOME, ".local/share"), XDG_CACHE_HOME: join(HOME, ".cache"), XDG_STATE_HOME: join(HOME, ".local/state"),
  KANDINSKY_VAULTS: join(BASE, "vaults.toml"), KANDINSKY_SECRETS_DIR: join(BASE, "secrets"),
  KANDINSKY_SERVER_CONFIG: join(BASE, "server.toml"), KANDINSKY_SERVER_STATE: join(BASE, "server.json"),
  KANDINSKY_AGENTS_FILE: join(BASE, "agents.json"), KANDINSKY_TRUST_TEST_BINARIES: "1",
  KANDINSKY_NO_BROWSER: "1", KANDINSKY_VAULT_TRASH: "1",
};
let core: ChildProcess;

test.beforeAll(async () => {
  rmSync(BASE, { recursive: true, force: true });
  mkdirSync(VAULT, { recursive: true });
  core = spawn(KANDINSKY, ["serve", VAULT, "--port", String(PORT)], { env, stdio: "ignore" });
  await expect.poll(() => fetch(`http://127.0.0.1:${PORT}/api/workspace`, { headers: { "x-kandinsky": "1" } }).then((r) => r.ok, () => false), { timeout: 60_000 }).toBe(true);
});
test.afterAll(() => { core?.kill(); rmSync(BASE, { recursive: true, force: true }); });

test("Home offers a first note, recents and Journal without requiring a notebook", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("response", (r) => { if (r.status() >= 500) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  await page.goto(`http://127.0.0.1:${PORT}/`);
  const first = page.getByRole("button", { name: "New note", exact: true });
  await expect(first).toBeVisible({ timeout: 20_000 });
  await expect(first).toHaveCount(1);
  await expect(page.getByTestId("sidebar").getByRole("button", { name: "New note", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recent work" })).toBeVisible();
  await expect(page.locator(".recent-empty")).toContainText("New note");
  await expect(page.getByRole("button", { name: "Add block", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Open tasks" })).toBeVisible();
  await expect(page.getByTestId("capture")).toBeVisible();
  await expect(page.getByTestId("daybook")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add today’s priorities…" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Today's log" })).toBeHidden();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: testInfo.outputPath(`home-${colorScheme}.png`) });
  }
  await page.getByText("More on Home", { exact: true }).click();
  await expect(page.getByText("Nothing captured yet today.")).toBeVisible();
  await page.getByText("More on Home", { exact: true }).click();
  const guide = page.getByRole("button", { name: "Getting started" });
  await guide.click();
  await expect(page.locator('.tour [data-command="ui.settings"]')).toBeVisible();
  await expect(page.locator('.tour [data-command="ui.workspace.switch"]')).toBeVisible();
  await expect(page.locator('.tour [data-command="ui.recovery"]')).toBeVisible();
  await expect(page.locator('.tour [data-command="ui.terminal.new"]')).toHaveCount(0);
  await expect(page.locator(".recent-work").getByRole("button", { name: "Open a file" })).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Optional extensions" })).toHaveCount(0);
  await guide.click();
  await page.waitForTimeout(1500);
  await expect(page.locator("body")).not.toContainText(/invalid date|\bundefined\b|\bNaN\b/i);
  await expect(page.locator(".toast[data-kind=error]")).toHaveCount(0);
  // the vault became one: its home page written once, nothing else of the user's touched
  expect(existsSync(join(VAULT, "Home.page"))).toBe(true);
  expect(existsSync(join(HOME, "Home.page"))).toBe(false);
  // a newcomer's keys type text: vim is off until asked for
  const config = await (await page.request.get(`http://127.0.0.1:${PORT}/api/config`, { headers: { "x-kandinsky": "1" } })).json();
  expect(config.config.vim).toBe(false);
  await first.click();
  await page.getByRole("textbox", { name: "New note", exact: true }).fill("First idea");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.locator('.live-cm[data-note="notes/First idea.md"] .cm-content')).toBeEditable();
  await page.getByTestId("nav-home").click();
  await expect(page.locator(".welcome").getByRole("button", {name:"First idea"})).toBeVisible();
  await page.getByTestId("nav-research").click();
  const shelf = page.getByTestId("daybook");
  await expect(shelf.getByRole("heading", { name: "Journal", exact:true })).toBeVisible();
  await expect(shelf.getByRole("button", { name: "New notebook" })).toBeVisible();
  await page.getByTestId("nav-home").click();
  await expect(page.locator(".welcome").getByRole("button", {name:"First idea"})).toBeVisible();

  await page.keyboard.press("Meta+,");
  const nav = page.getByRole("navigation", { name: "Settings pages" });
  await expect(nav).toBeVisible();
  await nav.getByRole("button", { name: /^Extensions/ }).first().click();
  await expect(page.getByRole("heading", { name: /Installed & Core Plugins/ })).toBeVisible();
  await expect(page.locator(".toast[data-kind=error]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the template picker offers the regular New note dialog in a fresh vault", async ({ page }) => {
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.getByTestId("sidebar").waitFor();
  await page.keyboard.press("Meta+n");
  const palette = page.getByTestId("palette");
  await expect(palette.getByText("Default note", { exact: true })).toBeVisible();
  await expect(palette.getByText("Travel plan", { exact: true })).toBeVisible();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "New note" });
  await expect(dialog.getByRole("combobox", { name: "Start with" })).toHaveValue("");
  await expect(dialog.getByRole("textbox")).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel" }).click();
});

test("an untouched former Home shows the new layout without rewriting the file", async ({ page }) => {
  const url = `http://127.0.0.1:${PORT}/`;
  await page.request.get(`${url}api/home`, { headers: { "x-kandinsky": "1" } });
  const path = join(VAULT, "Home.page");
  const before = readFileSync(path, "utf8");
  const legacy = readFileSync(new URL("../../crates/kandinsky-core/src/home-legacy.page", import.meta.url), "utf8");
  try {
    // Test the shipped layout with Windows newlines.
    const windows = legacy.replace(/\r?\n/g, "\r\n");
    writeFileSync(path, windows);
    await page.goto(url);
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recent work" })).toBeVisible();
    await page.getByRole("button", { name: "Layout", exact: true }).click();
    await expect(page.getByRole("button", { name: "Add block", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Block menu: Today's log" })).toBeVisible();
    expect(readFileSync(path, "utf8")).toBe(windows);

    const custom = `# A comment added to my Home\r\n${windows}`;
    writeFileSync(path, custom);
    await page.goto(url);
    // The greeting also reads "Today" until its date loads. Verify the file's title.
    const title = page.locator("h1.page-title");
    await expect(title).toBeVisible();
    await expect(title).toHaveText("Today");
    await expect(page.getByRole("heading", { name: "Today's log" })).toBeVisible();
    await expect(page.getByText("More on Home", { exact: true })).toHaveCount(0);
    expect(readFileSync(path, "utf8")).toBe(custom);
  } finally { writeFileSync(path, before); }
});

test("the phone layout keeps New note on Home", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://127.0.0.1:${PORT}/`);
  const first = page.locator(".recent-work").getByRole("button", { name: "New note", exact: true });
  await first.click();
  await expect(page.getByRole("dialog", { name: "New note" })).toBeVisible();
});

test("a narrow log column keeps the heading and navigation readable", async ({ page }, testInfo) => {
  const path = join(VAULT, "Narrow.page");
  try {
    writeFileSync(path, "title: Narrow\nrows:\n  - columns: [[log], [activity]]\n    widths: [1, 3]\n");
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.getByTestId("sidebar").waitFor();
    await page.keyboard.press("Control+p");
    await page.getByTestId("palette").getByRole("textbox").fill("Narrow.page");
    await page.getByTestId("palette").getByRole("button", { name: /Narrow/ }).first().click();
    const header = page.locator('[data-block="log"] .card-head');
    await expect(header.getByRole("button", { name: "Create today's log" })).toBeVisible();
    await expect(header.getByRole("heading")).toHaveText("Today's log");
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await header.screenshot({ path: testInfo.outputPath(`narrow-log-${colorScheme}.png`) });
      expect(await header.evaluate(el => [el, ...Array.from(el.children)].every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
    }
    await page.keyboard.press("Control+w");
    await expect(header).toBeHidden();
  } finally { rmSync(path, { force: true }); }
});

test("Home shows Focus tasks once, keeps tasks with the same title, and follows a folded Focus card", async ({ page }) => {
  const url = `http://127.0.0.1:${PORT}/`;
  await page.request.get(`${url}api/home`, { headers: { "x-kandinsky": "1" } });
  const home = join(VAULT, "Home.page"), focus = join(VAULT, "FOCUS.md"), other = join(VAULT, "Elsewhere.md");
  const original = [home, focus, other].map(path => [path, existsSync(path) ? readFileSync(path) : undefined] as const);
  try {
    writeFileSync(focus, "# Focus\r\n\r\n- [ ] Review plans\r\n- [ ] Confirm dates\r\n");
    writeFileSync(other, "- [ ] Review plans\n");
    await page.goto(url);
    const list = page.locator(".task-card");
    const rows = list.locator(".task");
    await expect(rows).toHaveCount(1);
    await expect(rows).toHaveAttribute("data-path", "Elsewhere.md");
    await expect(list.locator(".count")).toHaveText("1");
    const box = page.locator(".focus-md").getByRole("checkbox", { name: "Mark done: Confirm dates" });
    await box.press("Space");
    await expect.poll(() => readFileSync(focus, "utf8")).toContain("- [ ] Review plans\r\n- [x] Confirm dates");
    await list.getByRole("button", { name: "All" }).click();
    await expect(page.locator(".tasks .task .title", { hasText: "Review plans" })).toHaveCount(2);

    const custom = "title: Home\nrows:\n  - columns:\n      - [{ view: focus, home: true }]\n    collapsed: Priorities\n  - [{ view: tasks, home: true }]\n";
    writeFileSync(home, custom);
    await page.goto(url);
    await expect(rows).toHaveCount(2);
    const toggle = page.getByText("Priorities", { exact: true });
    await toggle.click();
    await expect(rows).toHaveCount(1);
    await toggle.click();
    await expect(rows).toHaveCount(2);
    expect(readFileSync(home, "utf8")).toBe(custom);
  } finally {
    for (const [path, content] of original) {
      if (content) writeFileSync(path, content);
      else rmSync(path, { force: true });
    }
  }
});

test("the vaults block offers a new vault and an existing folder, as the vault switcher does", async ({ page }) => {
  writeFileSync(join(VAULT, "Welcome.page"), "title: Welcome\nrows:\n  - [greeting]\n  - - view: vaults\n      title: Start with a vault\n");
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.getByTestId("sidebar").waitFor(); // the page is drawn before its keys are pressed
  await page.keyboard.press("Control+p");
  await page.keyboard.type("Welcome");
  await page.getByRole("dialog", { name: "Command palette" }).getByRole("button", { name: "Welcome" }).click();
  const block = page.getByTestId("vaults-block");
  await expect(block.getByRole("button", { name: "New vault…" })).toBeEnabled();
  await expect(block.getByRole("button", { name: "Open a folder…" })).toBeEnabled();
  // a core with no screen has no folder dialog (404): the folder is typed instead
  await block.getByRole("button", { name: "New vault…" }).click();
  await expect(page.getByRole("dialog", { name: "Command palette" }).getByPlaceholder(/Where the new vault goes/)).toBeVisible();
});

test("`kandinsky serve` in a bare home folder names what to do instead of serving the whole home", () => {
  const r = spawnSync(KANDINSKY, ["serve", "--port", String(PORT + 1)], { cwd: HOME, env, encoding: "utf8", timeout: 20_000 });
  expect(r.status).not.toBe(0);
  expect(r.stderr).toContain("kandinsky serve ~/Notes");
  expect(existsSync(join(HOME, ".kandinsky"))).toBe(false);
});
