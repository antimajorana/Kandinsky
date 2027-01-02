import { test, expect, type Page } from "@playwright/test";
import { openFile } from "./open";

const headers = { "x-kandinsky": "1" };
const config = async (p: Page) => (await (await p.request.get("/api/config", { headers })).json()).config;
const keymap = async (p: Page) => (await (await p.request.get("/api/keys", { headers })).json()).keys;
const start = async (page: Page) => {
  await page.goto("/");
  await page.getByTestId("nav-research").waitFor();
};

test("desktop tabs follow the visible order, split independently and make way for the phone bar", async ({ page }) => {
  await start(page);
  await openFile(page, "hubbard.md");
  await openFile(page, "journal.md");
  const groups = page.locator(".document-group");
  const tabs = groups.getByRole("tab");
  await expect(tabs).toHaveCount(3);
  await expect(page.getByTestId("open-tabs")).toHaveCount(0);
  await page.keyboard.press("Control+2");
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(tabs.nth(1)).toContainText("hubbard");
  await tabs.nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Split right" }).click();
  await expect(groups).toHaveCount(2);
  await expect(groups.locator(".dv-tabs-and-actions-container:visible")).toHaveCount(2);
  await groups.getByRole("tab", { name: "journal" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Unsplit", exact: true }).click();
  await expect(groups).toHaveCount(1);
  await expect(tabs).toHaveCount(3);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".phone-bar")).toBeVisible();
  await expect(groups.locator(".dv-tabs-and-actions-container")).toBeHidden();
  await page.setViewportSize({ width: 950, height: 720 });
  await expect(tabs).toHaveCount(3);
  const journal = groups.getByRole("tab", { name: "journal" });
  await journal.focus();
  await journal.press("Delete");
  await expect(journal).toHaveCount(0);
  await expect(tabs).toHaveCount(2);
});

test("the sidebar opens files directly and filters secondary tools with the keyboard", async ({ page }) => {
  await start(page);
  const sidebar = page.getByTestId("sidebar");
  await sidebar.getByRole("button", { name: "Open file explorer" }).click();
  await expect(page.locator(".explorer:visible")).toBeVisible();
  const tools = sidebar.getByRole("button", { name: "More tools" });
  await tools.click();
  const filter = page.getByRole("searchbox", { name: "Find a tool" });
  await expect(filter).toBeFocused();
  await filter.fill("not-a-tool");
  await expect(page.getByText("No matching tools")).toBeVisible();
  await filter.fill("portable work");
  await expect(page.getByRole("menuitem")).toHaveCount(1);
  await filter.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Portable workspaces" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tools).toBeFocused();
  await tools.click();
  await filter.fill("vault health");
  await filter.press("Enter");
  await expect(page.locator('[data-tool="vault"]')).toBeVisible();
});

test("rail menus keep their keyboard anchor and the focused command in a short window", async ({ page }) => {
  await page.setViewportSize({ width: 1060, height: 430 });
  await start(page);
  const rail = page.getByRole("navigation", { name: "Primary" });
  const home = rail.getByRole("button", { name: "Home", exact: true });
  await home.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: "Move later" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(home).toBeFocused();
  const tools = rail.getByRole("button", { name: "More tools" });
  await tools.press("ArrowDown");
  const menu = page.getByRole("menu", { name: "More tools" });
  const input = menu.getByRole("searchbox");
  const rows = menu.getByRole("menuitem");
  await input.press("ArrowUp");
  await expect(rows.last()).toBeFocused();
  await page.setViewportSize({ width: 980, height: 330 });
  await expect(rows.last()).toBeInViewport({ ratio: 1 });
  await expect(input).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Home");
  await expect(rows.first()).toBeFocused();
  await expect(rows.first()).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("/");
  await expect(input).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tools).toBeFocused();
});

test("one visible order survives reload, narrow windows and a return to desktop", async ({ page }) => {
  const before = await config(page);
  try {
    await start(page);
    const sidebar = page.getByTestId("sidebar");
    await expect(sidebar.getByRole("button", { name: "Customize sidebar" })).toHaveCount(0);
    await page.setViewportSize({ width: 1180, height: 330 });
    await expect(sidebar.getByRole("button", { name: "Settings", exact: true })).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 1180, height: 800 });
    await sidebar.getByRole("button", { name: "More tools" }).press("ArrowDown");
    const filter = page.getByRole("searchbox", { name: "Find a tool" });
    await expect(filter).toBeFocused();
    await filter.fill("customize sidebar");
    await filter.press("Enter");
    const modal = page.getByRole("dialog", { name: "Customize sidebar" });
    await modal.getByLabel("Show Calendar").uncheck();
    await expect(sidebar.getByTestId("nav-calendar")).toHaveCount(0);
    await modal.getByRole("button", { name: "Move Journal up" }).click();
    await expect(sidebar.locator(".nav-apps .app").first()).toHaveAccessibleName("Journal");
    await modal.getByLabel("Show Graph view").check();
    await expect(sidebar.getByTestId("nav-graph")).toBeVisible();
    await modal.getByRole("button", { name: "Done" }).click();
    await page.reload();
    await expect(sidebar.locator(".nav-apps .app").first()).toHaveAccessibleName("Journal");
    await sidebar.getByRole("button", { name: "More tools" }).click();
    await expect(page.getByRole("menuitem", { name: /Calendar/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 375, height: 750 });
    const bar = page.locator(".phone-bar");
    await expect(bar.locator("button").first()).toHaveAccessibleName("Journal");
    await bar.getByRole("button", { name: "Tabs" }).click();
    await page.getByRole("button", { name: "Customize shortcuts" }).click();
    await modal.getByRole("button", { name: "Restore default shortcuts" }).click();
    await expect(bar.locator("button").first()).toHaveAccessibleName("Home");
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1180, height: 800 });
    await expect(sidebar.getByTestId("nav-calendar")).toBeVisible();
    await expect(sidebar.getByTestId("nav-graph")).toHaveCount(0);
    await sidebar.getByRole("button", { name: "Files", exact: true }).click();
    await expect(sidebar.locator(".tree-scroll")).toBeHidden();
    await page.reload();
    await expect(sidebar.getByRole("button", { name: "Files", exact: true })).toHaveAttribute("aria-expanded", "false");
    await sidebar.getByRole("button", { name: "Files", exact: true }).click();
    await expect(sidebar.locator(".tree-scroll")).toBeVisible();
  } finally { await page.request.put("/api/config", { headers, data: before }); }
});

test("palette scopes keep the query, focus and full text search", async ({ page }) => {
  await start(page);
  await page.getByTestId("sidebar").getByRole("button", { name: "Search", exact: true }).click();
  const palette = page.getByTestId("palette");
  const box = palette.getByRole("textbox");
  const scope = (name: string) => palette.getByRole("group", { name: "Search in" }).getByRole("button", { name, exact: true });
  await box.fill("hubbard");
  await scope("Files").click();
  await expect(box).toBeFocused();
  await expect(palette.locator('[data-path="notes/hubbard.md"]')).toBeVisible();
  await scope("Commands").click();
  await expect(box).toHaveValue(">hubbard");
  await expect(palette.locator('[data-path="notes/hubbard.md"]')).toHaveCount(0);
  await scope("Tabs").click();
  await expect(box).toHaveValue("%hubbard");
  await scope("More").click();
  await scope("Headings").click();
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("#hubbard");
  await scope("Headings").click();
  await scope("Backlinks").click();
  await expect(box).toHaveValue("~hubbard");
  await scope("Capture").click();
  await expect(box).toHaveValue("hubbard");
  await scope("All").click();
  await expect(box).toHaveValue("hubbard");
  await palette.getByRole("button", { name: "Search in workspace", exact: true }).last().click();
  await expect(palette).toBeHidden();
  await expect(page.getByRole("textbox", { name: "Search", exact: true }).first()).toHaveValue("hubbard");
});

test("the palette finds a journal entry by its date and highlights the readable title", async ({ page }) => {
  const path = "research/journal/Waves/2026-03-19 09-14-00 Dispersion limit.md";
  expect((await page.request.put("/api/file", { headers, data: { path, text: "# Dispersion limit\n" } })).ok()).toBe(true);
  await start(page);
  await page.keyboard.press("Control+p");
  const bar = page.getByTestId("palette");
  const row = bar.locator(`[data-path="${path}"]`);
  await bar.getByRole("textbox").fill("2026-03-19");
  await expect(row.locator(".title")).toHaveText("Dispersion limit");
  await expect(row.locator(".detail")).toHaveText("2026-03-19 09:14:00 · Waves");
  await bar.getByRole("textbox").fill("dispersion");
  await expect(row.locator(".title mark")).toHaveText("Dispersion");
  await row.click();
  await expect(page.locator(".cm-content").first()).toContainText("Dispersion limit");
  await page.request.post("/api/fs/trash", { headers, params:{path} });
});

test("a narrow journal keeps an unfinished entry while browsing, with no overflow", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto("/");
  const bar = page.locator(".phone-bar");
  await bar.getByRole("button", { name: "Journal" }).click();
  const journal = page.locator('[data-tool="journal"]');
  await journal.getByRole("button", { name: "Research entry" }).click();
  await journal.getByLabel("Entry title").fill("Reading notes");
  await journal.getByLabel("Notes", { exact: true }).fill("Check the units.");
  await journal.getByRole("button", { name: /^Entries/ }).click();
  await expect(journal.getByLabel("Entry title")).toBeHidden();
  await expect(journal.getByLabel("Search journal")).toBeVisible();
  await journal.getByRole("button", { name: "New entry" }).click();
  await expect(journal.getByLabel("Notes", { exact: true })).toHaveValue("Check the units.");
  await expect(journal.getByLabel("Entry title")).toHaveValue("Reading notes");
  expect(await journal.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await openFile(page, "hubbard.md");
  const tools = page.getByRole("button", { name: "Page tools" });
  await expect(page.getByTestId("editor-more-btn")).toBeHidden();
  await tools.click();
  await expect(page.getByTestId("editor-more-btn")).toBeVisible();
  await tools.click();
  await expect(page.getByTestId("editor-more-btn")).toBeHidden();
});

test("portable preferences are optional, reviewed and bounded by existing commands", async ({ page }) => {
  const before = await config(page), keys = await keymap(page);
  try {
    await start(page);
    await page.getByRole("button", { name: "More tools" }).click();
    await page.getByRole("menuitem", { name: /Portable workspaces/ }).click();
    const pane = page.locator('[data-tool="workspaces"]');
    async function download() {
      const result = page.waitForEvent("download");
      await pane.getByText("Export current layout").click();
      const bytes = await (await (await result).createReadStream()).toArray();
      return JSON.parse(Buffer.concat(bytes).toString());
    }
    const plain = await download();
    expect(plain.profile).toBeUndefined();
    expect(plain.shell.sidebarWidth).toBeGreaterThanOrEqual(180);
    expect(plain.shell.foldedSections).toEqual([]);
    await pane.getByLabel(/Include my sidebar/).check();
    const record = await download();
    expect(record.profile.sidebar.visible).toContain("research");
    expect(typeof record.profile.extensions.manuscripts).toBe("boolean");
    expect(record.profile.extensions.oidc_client_id).toBeUndefined();
    record.profile.sidebar.visible = ["research", "home"];
    record.profile.sidebar.more = ["calendar", "library"];
    record.profile.keys = {"ui.research":"Ctrl+Shift+F9", "ui.calendar":"F1", "unknown.script":"Ctrl+Shift+F8"};
    record.profile.extensions = {manuscripts: !record.profile.extensions.manuscripts, "missing-plugin":true};
    await pane.locator('input[type="file"]').setInputFiles({name:"layout.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(record))});
    await expect(pane.getByText(/In use by Command palette/)).toBeVisible();
    await expect(pane.getByText("Not installed here")).toBeVisible();
    await expect(pane.getByText("unknown.script")).toHaveCount(0);
    await expect(pane.getByRole("button", { name: "Apply selected preferences" })).toBeDisabled();
    expect((await config(page)).ui.apps_order).toEqual(before.ui.apps_order);
    await pane.getByRole("checkbox", { name: /Sidebar and phone/ }).check();
    await pane.getByRole("checkbox", { name: /Open Journal/ }).check();
    await pane.getByRole("button", { name: "Apply selected preferences" }).click();
    await expect(pane.getByText("Applied 2 of 2 changes.")).toBeVisible();
    expect((await config(page)).plugins).toEqual(before.plugins);
    expect((await keymap(page))["ui.research"]).toBe("Ctrl+Shift+F9");
    expect((await keymap(page))["ui.calendar"]).toBe(keys["ui.calendar"]);
    await page.keyboard.press("Control+Shift+F9");
    await expect(page.locator('[data-tool="journal"]')).toBeVisible();
  } finally {
    await page.request.put("/api/keys", { headers, data: { id: "ui.research", keys: keys["ui.research"] ?? null } });
    await page.request.put("/api/config", { headers, data: before });
  }
});


test("the header steps through visits and Zen mode returns to the same note", async ({ page }) => {
  await start(page);
  await openFile(page, "hubbard.md");
  await openFile(page, "aids.md");
  const header = page.locator(".kandinsky-pane-topbar:visible").first();
  await expect(header.getByRole("button", {name: "Contents of aids"})).toBeVisible();
  await header.getByRole("button", {name: "Go back"}).click();
  await expect(header.getByRole("button", {name: "Contents of hubbard"})).toBeVisible();
  await header.getByRole("button", {name: /Page location/}).click();
  await page.getByRole("menuitem", {name: "Go forward"}).click();
  await expect(header.getByRole("button", {name: "Contents of aids"})).toBeVisible();
  await header.getByRole("button", {name: "Focus (Zen mode)"}).click();
  await expect(page.locator("html")).toHaveClass(/kandinsky-zen/);
  await expect(header).toBeHidden();
  await page.keyboard.press("F11");
  await expect(header.getByRole("button", {name: "Contents of aids"})).toBeVisible();
});

test("capture has a touch action and clears the box only after a save", async ({ page }) => {
  await start(page);
  const input = page.getByTestId("capture").first();
  const fake = "A thought from the home screen";
  await input.fill(fake);
  // Accept in memory to keep the shared daily log intact.
  let sent = "";
  await page.route("**/api/capture", async route => {
    sent = route.request().postData() ?? "";
    await route.fulfill({ json: { path:"log/2026-01-05.md", line:2 } });
  });
  await page.getByRole("button", { name: "Save capture", exact: true }).click();
  await expect(input).toHaveValue("");
  expect(sent).toContain(fake);
});

for (const height of [900, 330]) {
  test(`hovering the collapsed rail keeps shortcuts in place and the footer at the bottom at ${height}px`, async ({ page }) => {
    await page.setViewportSize({ width: 1180, height });
    await start(page);
    const sidebar = page.getByTestId("sidebar");
    const rail = sidebar.getByRole("navigation", { name: "Primary" });
    const footer = rail.locator(".side-foot");
    const positions = () => rail.locator("button").evaluateAll(buttons => buttons.map(b => ({
      id: b.dataset.testid ?? b.getAttribute("aria-label"), ...b.getBoundingClientRect().toJSON(),
    })));
    const expanded = await positions();
    await sidebar.getByTestId("sidebar-toggle").click();
    await page.mouse.move(900, 140);
    await expect(sidebar).not.toHaveClass(/wide/);
    expect(await positions()).toEqual(expanded);
    if (height === 330) {
      // Only the shortcuts above the footer should move when scrolled.
      const scroller = rail.locator(".rail-scroll");
      await scroller.evaluate(el => { el.scrollTop = el.scrollHeight; });
      await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      await expect(rail.getByRole("button", { name: "Open file explorer" })).toBeInViewport({ ratio: 1 });
    }
    const before = await positions();
    expect(before.slice(-3).map(b => b.id)).toEqual(["More tools", "Trash", "Settings"]);
    await expect(footer).toBeInViewport({ ratio: 1 });
    const gap = await footer.evaluate(el => el.parentElement!.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom);
    expect(gap).toBeLessThanOrEqual(10);
    const slot = page.locator(".notion-slot");
    const bounds = await slot.boundingBox();
    await page.screenshot({ path: test.info().outputPath("collapsed.png") });
    await page.mouse.move(20, height / 2);
    await expect(sidebar).toHaveClass(/peek/);
    await expect(sidebar.locator(".vault-head")).toBeVisible();
    expect(await positions()).toEqual(before);
    expect(await slot.boundingBox()).toEqual(bounds);
    await page.screenshot({ path: test.info().outputPath("hover.png") });
    await page.mouse.move(900, 140);
    await expect(sidebar).not.toHaveClass(/peek/);
    expect(await positions()).toEqual(before);
  });
}
