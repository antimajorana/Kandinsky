import { expect, test, type Page } from "@playwright/test";
import { openFile, runCommand } from "./open";

async function start(page: Page) {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
}

test("startup reads the layout alongside preferences but waits for both before showing Home", async ({ page }) => {
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  let shell = false, layout = false;
  // The shared fixture disables restoration to isolate unrelated tests.
  await page.route("**/api/config", async route => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    json.config.ui.restore_layout = true;
    await route.fulfill({response, json});
  });
  await page.route("**/api/exists?*", async route => {
    const path = new URL(route.request().url()).searchParams.get("path");
    if (path === ".kandinsky/cache/shell.json") {
      shell = true;
      await slow;
    }
    if (path === ".kandinsky/cache/layout.json") layout = true;
    if (path === ".kandinsky/cache/layout.json" || path === ".kandinsky/cache/shell.json") {
      return route.fulfill({json:false});
    }
    await route.continue();
  });
  try {
    await page.goto("/", {waitUntil:"domcontentloaded"});
    await expect.poll(() => shell && layout).toBe(true);
    await expect(page.getByText("Finish the GW notes.")).toHaveCount(0);
  } finally { release(); }
  await expect(page.getByText("Finish the GW notes.")).toBeVisible();
});

test("Home keeps navigation history without repeating its own destination", async ({ page }) => {
  await start(page);
  const home = page.locator(".page-pane:visible").first();
  const top = home.locator(".kandinsky-pane-topbar");
  await expect(home.locator(".today-head .eyebrow").first()).toHaveText(/^(Late night|Good morning|Good afternoon|Good evening)$/);
  await expect(page.getByTestId("nav-home")).toBeVisible();
  const rename = home.getByRole("button", {name: "Rename page title"});
  await rename.press("Enter");
  await home.getByRole("textbox", {name:"Page title", exact:true}).press("Escape");
  await expect(rename).toBeFocused();
  await expect(top.getByRole("button", {name: /Open .* home|Page location/})).toHaveCount(0);
  await openFile(page, "aids.md");
  const editor = page.locator(".editor-pane:visible").first();
  await expect(editor.getByRole("button", {name:"Show notes in the explorer"})).toBeVisible();
  await editor.getByRole("button", {name:"Go back", exact:true}).click();
  await expect(top.getByRole("button", {name: /Open .* home|Page location/})).toHaveCount(0);
  await top.getByRole("button", {name:"Go forward", exact:true}).click();
  await expect(editor.getByRole("button", {name:"Contents of aids"})).toBeVisible();
});

test("turning off breadcrumbs retains navigation and the concise page menu", async ({ page }) => {
  await page.route("**/api/config", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const data = await response.json();
    data.config.editor.breadcrumbs = false;
    data.config.developer_mode = false;
    await route.fulfill({ response, json: data });
  });
  await start(page);
  await openFile(page, "aids.md");
  const top = page.locator(".editor-pane:visible .kandinsky-pane-topbar").first();
  await expect(top.getByRole("button", { name: /Page location|Show notes in the explorer/ })).toHaveCount(0);
  await expect(top.getByRole("button", { name: "Go back" })).toBeVisible();
  await expect(page.getByTestId("sb-words")).toBeVisible();
  const actions = top.getByRole("button", { name: "Page actions" });
  await actions.press("ArrowDown");
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Reading layout…" })).toBeFocused();
  expect(await menu.getByRole("menuitem").count()).toBeLessThanOrEqual(10);
  await expect(menu).not.toContainText(/\d+ words?/);
  await menu.getByRole("menuitem", { name: "Reading layout…" }).press("Enter");
  await expect(menu.getByRole("menuitem", { name: /Raw Markdown/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(actions).toBeFocused();
});

test("a narrow Recovery Center keeps keyboard access to hidden layouts and wraps focus", async ({page}) => {
  await start(page);
  await page.setViewportSize({width:390,height:680});
  await runCommand(page,"Recovery Center","Recovery Center");
  const dialog = page.getByRole("dialog", {name:"Recovery Center"});
  const close = dialog.getByRole("button", {name:"Close", exact:true});
  const layouts = dialog.locator("summary").filter({hasText:"Earlier layouts"});
  await expect(layouts).toBeVisible();
  await close.press("Shift+Tab");
  await expect(layouts).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await layouts.press("Enter");
  await expect(layouts.locator("..")).toHaveJSProperty("open",true);
  expect(await dialog.locator(".body").evaluate(el=>el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("idle editor controls reappear on hover, keyboard focus and forced colours", async ({ page }) => {
  await start(page);
  await openFile(page, "aids.md");
  const header = page.locator(".kandinsky-pane-topbar:visible").first();
  const contents = header.getByRole("button", { name: "Contents of aids" });
  const focus = header.getByRole("button", { name: "Focus (Zen mode)" });
  const actions = header.getByRole("button", { name: "Page actions" });
  const editor = page.locator(".cm-content:visible").first();
  await editor.focus();
  await page.mouse.move(8, 8);
  await expect(contents).toHaveCSS("opacity", "0");
  await expect(actions).toHaveCSS("opacity", "1");
  await actions.hover();
  await expect(contents).toHaveCSS("opacity", "1");
  await page.mouse.move(8, 8);
  await actions.press("Shift+Tab");
  await expect(focus).toBeFocused();
  await expect(focus).toHaveCSS("opacity", "1");
  await expect(contents).toHaveCSS("opacity", "1");

  const status = page.getByTestId("conn");
  await expect(status).toHaveAttribute("title", "Connected");
  await expect(status.locator(".conn-label")).toHaveCSS("width", "1px");
  await editor.focus();
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await expect(contents).toHaveCSS("opacity", "1");
  await expect(contents).toHaveCSS("transition-duration", "0s");
  await expect(status.locator(".conn-label")).not.toHaveCSS("width", "1px");
});

test("Notifications and Reminders open independently of the hidden phone sidebar", async ({page}) => {
  await start(page);
  await page.setViewportSize({width:390, height:844});
  await expect(page.locator(".phone-bar")).toBeVisible();
  await runCommand(page, "Notifications and alerts", "Notifications and alerts");
  const modal = page.getByRole("dialog", {name:"Notifications", exact:true});
  await expect(modal).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await runCommand(page, "Reminders: add", "Reminders: add");
  await expect(modal.getByLabel("Reminder title")).toBeVisible();
});

test("Notifications links to one Inbox with a keyboard-accessible empty state", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await start(page);
  await runCommand(page, "Notifications and alerts", "Notifications and alerts");
  const modal = page.getByRole("dialog", { name: "Notifications", exact: true });
  const sections = modal.getByRole("navigation", { name: "Notification sections" });
  await expect(sections.getByRole("button", { name: /Captures|Inbox/ })).toHaveCount(0);
  const messages = sections.getByRole("button", { name: /^Messages/ });
  await messages.press("Space");
  await expect(messages).toHaveAttribute("aria-pressed", "true");
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/captures", async route => {
    await waiting;
    await route.fulfill({ json: { items: [], total: 0, open: 0 } });
  });
  const inbox = page.getByTestId("captures");
  try {
    await modal.getByRole("button", { name: "Open Inbox" }).press("Enter");
    await expect(modal).toBeHidden();
    const status = inbox.getByText("Loading captures…");
    await expect(status).toHaveAttribute("role", "status");
    await expect.poll(() => status.evaluate(el => getComputedStyle(el, "::before").animationName)).toBe("none");
  } finally { release(); }
  await expect(inbox.getByText("No captures yet")).toBeVisible();
  const tabs = inbox.getByRole("tab");
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press("End");
  const links = inbox.getByRole("tab", { name: /Links/ });
  await expect(links).toBeFocused();
  await expect(links).toHaveAttribute("aria-selected", "true");
  await expect(inbox.getByText("No saved links")).toBeVisible();
  await expect(inbox.getByRole("button", { name: "Quick capture" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.first()).toBeFocused();
});

test("file and Base menus support keyboard navigation and restore the trigger", async ({ page }) => {
  await start(page);
  await page.getByTestId("sidebar").getByRole("button", { name: "Open file explorer" }).click();
  const explorer = page.locator(".explorer:visible");
  const folder = explorer.getByRole("button", { name: "Folder actions" });
  await expect(explorer.locator(".x-row").first()).toBeVisible();
  await folder.press("ArrowDown");
  await expect(folder).toHaveAttribute("aria-expanded", "true");
  const menu = page.getByRole("menu", { name: "Folder actions" });
  await expect(menu.getByRole("menuitem", { name: "List", exact: true })).toBeFocused();
  await page.keyboard.press("/");
  const search = page.getByRole("searchbox", { name: "Find a command" });
  await expect(search).toBeFocused();
  await search.fill("missing command here");
  await expect(menu.getByRole("status")).toHaveText("No matching commands");
  await search.fill("hidden files");
  await search.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: /hidden files/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(folder).toBeFocused();
  await expect(folder).toHaveAttribute("aria-expanded", "false");

  await openFile(page, "all.base");
  const pane = page.locator(".base-pane");
  const fileActions = pane.getByRole("button", { name: "Base file actions" });
  await fileActions.press("ArrowDown");
  await search.fill("move to trash");
  await search.press("Enter");
  await expect(page.getByRole("menuitem", { name: /Move to Trash/ })).toBeFocused();
  await expect(page.getByRole("menuitem", { name: /Remove view/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(fileActions).toBeFocused();

  const options = pane.getByRole("button", { name: "View options" });
  await options.press("ArrowDown");
  await page.keyboard.press("c");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu", { name: "Change layout" })).toBeVisible();
  await expect(options).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(options).toBeFocused();
  await expect(options).toHaveAttribute("aria-expanded", "false");

  const views = pane.locator(".view-switch");
  await views.press("ArrowDown");
  await page.keyboard.press("e");
  await expect(page.getByRole("menuitem", { name: /^Early/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(views).toHaveText("Early");
  await expect(views).toBeFocused();
});

test("advanced editor settings load on demand and remain searchable when folded", async ({ page }) => {
  await start(page);
  await page.keyboard.press("Meta+,");
  await page.getByTestId("settings-nav-writing").click();
  const advanced = page.getByTestId("settings-advanced");
  const option = page.locator('.row[data-path="editor.strict_line_breaks"]');
  await expect(advanced).toBeVisible();
  await expect(option).toHaveCount(0);
  await advanced.locator("summary").press("Enter");
  await expect(option).toBeVisible();
  await advanced.locator("summary").press("Space");
  await expect(option).toBeHidden();
  await page.getByRole("textbox", { name: "Search settings" }).fill("strict_line_breaks");
  await expect(option).toBeVisible();
});

test("single-pane Focus keeps both split documents and restores them on exit", async ({ page }) => {
  await start(page);
  await page.keyboard.press("Meta+,");
  const search = page.getByRole("textbox", { name: "Search settings" });
  await search.fill("focus one pane");
  await page.locator(".hit .feat").filter({ hasText: "Focus on one pane" }).press("Enter");
  const setting = page.getByRole("switch", { name: "Focus on one pane" });
  await expect(setting).toBeFocused();
  await setting.press("Space");
  await expect(setting).toBeChecked();
  await page.reload();
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, "aids.md");
  const aids = page.locator('.live-cm[data-note="notes/aids.md"]');
  await expect(aids).toBeVisible();
  await openFile(page, "hubbard.md");
  const other = page.locator('.live-cm[data-note="notes/hubbard.md"]');
  await expect(other).toBeVisible();
  await page.locator(".document-group").getByRole("tab", { name: "aids", exact: true }).click({ button: "right" });
  const commands = page.getByRole("searchbox", { name: "Find a command" });
  await commands.fill("split right");
  await commands.press("Enter");
  await expect(aids).toBeVisible();
  await expect(other).toBeVisible();
  await aids.locator(".cm-content").focus();
  await page.keyboard.press("F11");
  const exit = page.getByRole("button", { name: "Exit Focus", exact: true });
  await expect(exit).toBeVisible();
  await expect(aids).toBeVisible();
  await expect(other).toBeHidden();
  await exit.press("Enter");
  await expect(exit).toBeHidden();
  await expect(aids).toBeVisible();
  await expect(other).toBeVisible();
});

test("Inbox ignores a second shortcut while a capture update is pending", async ({ page }) => {
  await start(page);
  const item = { kind: "line", path: "log/2025-03-04.md", line: 2, day: "2025-03-04", text: "Pick up books", state: "open", source: "- Pick up books", pictures: [] };
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let writes = 0, saved = false;
  await page.route("**/api/captures", route => route.fulfill({ json: { items: saved ? [] : [item], total: 1, open: saved ? 0 : 1 } }));
  await page.route("**/api/captures/triage", async route => {
    writes++;
    await waiting;
    saved = true;
    await route.fulfill({ json: {} });
  });
  await runCommand(page, "Inbox for captures", "Inbox for captures");
  const inbox = page.getByTestId("captures");
  await expect(inbox.getByRole("tab", { name: /To review/ })).toHaveAttribute("aria-selected", "true");
  const row = inbox.locator("li.row", { hasText: item.text });
  try {
    await row.press("t");
    await expect(row).toHaveAttribute("aria-busy", "true");
    await expect.poll(() => writes).toBe(1);
    await row.press("d");
  } finally { release(); }
  await expect(row).toHaveCount(0);
  expect(writes).toBe(1);
});
test("Home shows Focus while task scanning is pending, then replaces the preview with the summary", async ({page}) => {
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/today", async route => {
    const response = await route.fetch();
    const json = await response.json();
    await delayed;
    json.focus.text = "# Focus\n\n- [ ] Updated priority";
    await route.fulfill({ response, json });
  });
  const focus = page.locator(".card.focus");
  const tasks = page.locator(".card.task-card");
  try {
    await page.goto("/");
    await expect(focus).toContainText("Finish the GW notes.", {timeout: 15000});
    await expect(tasks).toHaveAttribute("aria-busy","true");
  } finally { release(); }
  await expect(tasks).toHaveAttribute("aria-busy","false");
  await expect(focus.getByRole("checkbox", {name:"Mark done: Updated priority"})).toBeEnabled();
  await expect(focus).not.toContainText("Finish the GW notes.");
});
