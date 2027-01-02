import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { verticalTabs as useVerticalTabs } from "./vertical";
import { shownName } from "../src/lib/paths";

// docs/guides/SHELL.md: the shell is files. Layouts are JSON in the vault (the current one, and named
// workspaces that are also commands); vaults are a list the chooser reads and writes.
const H = { "x-kandinsky": "1" };
const openFile = async (page: Page, name: string) => {
  await page.keyboard.press("Control+p");
  const palette = page.getByTestId("palette");
  await expect(palette.getByRole("textbox")).toBeFocused();
  await page.keyboard.type(name);
  await expect(palette.getByText(shownName(name), { exact: true }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(openTabs(page).locator(".pane-row.active")).toContainText(shownName(name));
  await expect(page.locator(".cm-editor.cm-focused")).toBeVisible(); // the note takes the keys once loaded
};
const run = async (page: Page, command: string) => {
  await page.keyboard.press("Meta+e"); // the palette from anywhere (Ctrl+K is "link" in a note)
  const palette = page.getByTestId("palette");
  await expect(palette.getByRole("textbox")).toBeFocused();
  await page.keyboard.type(command);
  await expect(palette.getByText(command).first()).toBeVisible();
  await page.keyboard.press("Enter");
};
// the open tabs are the rows of the sidebar's Open section
function openTabs(page: Page) { return page.getByTestId("sidebar").getByTestId("open-tabs"); }
const tabs = (page: Page) => openTabs(page).locator(".pane-row");
// Enable the sidebar's Open section while testing workspace restoration.
// The config is shared by every spec of the run: it is put back after the test, whatever its outcome.
let savedConfig: unknown = null;
async function verticalTabs(request: APIRequestContext) {
  const cfg = (await (await request.get("/api/config", { headers: H })).json()).config;
  savedConfig = cfg;
  expect((await request.put("/api/config", { headers: H, data: { ...cfg, ui: { ...cfg.ui, tabs: "vertical" } } })).ok()).toBe(true);
}
test.afterEach(async ({ request }) => {
  if (savedConfig) await request.put("/api/config", { headers: H, data: savedConfig });
  savedConfig = null;
});

test("New note stays visible in the sidebar and opens an editable Markdown file", async ({ page, request }) => {
  const title = "Sidebar draft";
  const path = `notes/${title}.md`;
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  const sidebar = page.getByTestId("sidebar");
  try {
    await sidebar.getByRole("button", { name: "New note", exact: true }).click();
    await expect(page.getByText("Saves in notes/", { exact: false })).toBeVisible();
    await page.getByRole("textbox", { name: "New note", exact: true }).fill(title);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.locator(`.live-cm[data-note="${path}"] .cm-content`)).toHaveAttribute("contenteditable", "true");
    await expect(sidebar.locator(`.tree-scroll [data-path="${path}"]`)).toBeVisible();
    const saved = await request.get(`/api/file?path=${encodeURIComponent(path)}`, { headers: H });
    expect(saved.ok()).toBe(true);
    expect((await saved.json()).text).toContain("date:");
    expect((await request.get(`/api/file?path=${encodeURIComponent(title)}.md`, { headers: H })).ok()).toBe(false);
  } finally {
    await request.post(`/api/fs/trash?path=${encodeURIComponent(path)}`, { headers: H });
  }
});

test("a workspace saves the open tabs to a file, and switching to it brings them back", async ({ page, request }) => {
  await verticalTabs(request);
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor(); // home has loaded
  await openFile(page, "aids.md");
  await openFile(page, "related.md");
  await expect(tabs(page).filter({ hasText: "related" })).toBeVisible();
  await run(page, "Workspace: Save current layout");
  const chooser = page.getByRole("dialog", { name: "Workspaces" });
  const name = chooser.getByRole("textbox", { name: "Workspace name" });
  await expect(name).toBeFocused();
  await name.fill("Pair");
  await page.keyboard.press("Enter");
  await expect(chooser).toBeHidden();
  await expect.poll(() => request.get("/api/file?path=.kandinsky/workspaces/Pair.json", { headers: H }).then((r) => r.status())).toBe(200);

  // close both, then come back to them in one step — as a command of its own
  await tabs(page).filter({ hasText: "related" }).locator(".pane-main").click();
  await page.keyboard.press("Control+w");
  await tabs(page).filter({ hasText: "aids" }).locator(".pane-main").click();
  await page.keyboard.press("Control+w");
  await expect(tabs(page).filter({ hasText: "aids" })).toHaveCount(0);
  await run(page, "Workspace: Pair");
  await expect(tabs(page).filter({ hasText: "aids" })).toBeVisible();
  await expect(tabs(page).filter({ hasText: "related" })).toBeVisible();

  // the current layout is a file too: a reload of the window keeps the tabs
  await expect.poll(() => request.get("/api/file?path=.kandinsky/cache/layout.json", { headers: H }).then((r) => r.json()).then((j) => String(j.text ?? ""))).toContain("related.md");
  await page.reload();
  await expect(tabs(page).filter({ hasText: "related" })).toBeVisible();
});

test("the vault chooser lists vaults, opens a typed folder and creates it only when asked", async ({ page, request }) => {
  const root: string = (await (await request.get("/api/workspace", { headers: H })).json()).root;
  const personal = `${root}-personal`;
  // the run's own folder name (KANDINSKY_PW_WS may move it); a Windows root is written with backslashes
  const baseName = (p: string) => p.split(/[\\/]/).pop()!;
  const name = baseName(personal);
  const vaults = () => request.get("/api/vaults", { headers: H }).then((r) => r.json()).then((l) => (l.vaults as { path: string; missing: boolean }[]));
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  // the vault's name in the sidebar is the chooser: the switcher dialog (0d396e1), a typed folder offered to open
  await page.getByTestId("sidebar").getByRole("button", { name: baseName(root) }).click();
  const dlg = page.getByTestId("vault-switcher");
  await expect(dlg.getByRole("textbox", { name: "Search vaults" })).toBeFocused();
  await page.keyboard.type(personal);
  await dlg.getByText(`Open the folder ${personal}`).click();
  // not a folder yet: nothing is created until the user says so
  await expect(page.getByTestId("palette").getByText(`Create a new vault at ${personal}`)).toBeVisible();
  expect((await vaults()).some((v) => v.path === personal)).toBe(false);
  await page.keyboard.press("Enter");
  await expect.poll(vaults).toContainEqual(expect.objectContaining({ path: personal, missing: false }));
  // listed next time (from this window's vault: the new one is the window's own there), and forgettable (the folder stays)
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.keyboard.press("Control+Alt+v");
  const row = dlg.locator(`[data-vault="${name}"]`);
  await expect(row).toBeVisible();
  await row.hover();
  await row.getByRole("button", { name: "Remove" }).click();
  await row.getByRole("button", { name: "Remove?" }).click();
  await expect.poll(vaults).not.toContainEqual(expect.objectContaining({ path: personal }));
});

test.describe("vertical sidebar tabs", () => {
  useVerticalTabs(test);
  test("quick open: Ctrl+Enter opens the file beside the active tab instead of over it", async ({ page }) => {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    const palette = page.getByTestId("palette");
    const side = page.getByTestId("sidebar");
    await page.keyboard.press("Control+p");
    await expect(palette.getByRole("textbox")).toBeFocused();
    await page.keyboard.type("hubbard");
    await expect(palette.getByText("hubbard", { exact: true }).first()).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.locator(".cm-editor.cm-focused")).toBeVisible();
    await page.keyboard.press("Control+p");
    await expect(palette.getByRole("textbox")).toBeFocused();
    await page.keyboard.type("related");
    await expect(palette.getByText("related", { exact: true }).first()).toBeVisible();
    await expect(palette.getByText("open beside")).toBeVisible();
    await page.keyboard.press("Control+Enter");
    // the two halves: two Dockview groups on screen, with one active row and one split-shown row in Open tabs
    const open = side.getByTestId("open-tabs");
    const split = open.locator(".pane-row.active, .pane-row.split-shown");
    await expect(page.locator(".dv-groupview")).toHaveCount(2);
    await expect(split).toHaveCount(2);
    await expect(open.locator(".pane-row.active")).toHaveText(/related/);
    await expect(open.locator(".pane-row.split-shown")).toHaveText(/hubbard/);
    await expect(page.locator(".cm-editor.cm-focused", { hasText: "Related" })).toBeVisible(); // the new note takes the keys once loaded
    // a third file opened beside goes to the other split, not a third one
    await page.keyboard.press("Control+p");
    await expect(palette.getByRole("textbox")).toBeFocused();
    await page.keyboard.type("paste");
    await expect(palette.getByTestId("palette-item").filter({ hasText: "paste" }).first()).toBeVisible();
    await page.keyboard.press("Control+Enter");
    await expect(page.locator(".dv-groupview")).toHaveCount(2);
    await expect(split).toHaveCount(2);
    await expect(open.locator(".pane-row.active")).toHaveText(/paste/);
    await expect(split.filter({ hasText: "related" })).toHaveCount(1);
  });
});

// The Notion sidebar is the side panel: its tree (the Files tool) stays in it and the sidebar hides and comes back with the
// tree as it was (Super+B, the button in its header, the Files command that expands it again).
test("the sidebar hides and comes back without closing its tree (Super+B, the button in its header, the Files command)", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  const side = page.getByTestId("sidebar");
  const tree = side.locator(".tree-scroll"), notes = side.locator('.row[data-path="notes"]');
  try {
    await expect(tree).toBeVisible();
    await expect(page.locator(".dv-groupview").filter({ hasNot: page.locator(".side-pane") }).locator(".dv-tab", { hasText: "Files" }), "a tool is not a tab").toHaveCount(0);
    await notes.click(); // a folder unfolded in the tree: the proof that it is not closed meanwhile
    await expect(side.locator('.row[data-path="notes/hubbard.md"]')).toBeVisible();
    await side.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(tree).toBeHidden();
    await page.keyboard.press("Meta+b");
    await expect(tree).toBeVisible();
    await expect(side.locator('.row[data-path="notes/hubbard.md"]')).toBeVisible();
    await page.keyboard.press("Meta+b");
    await expect(tree).toBeHidden();
    await page.keyboard.press("Meta+Shift+f"); // the Files tool asked for: the sidebar comes back with it
    await expect(tree).toBeVisible();
    await expect(side.locator('.row[data-path="notes/hubbard.md"]')).toBeVisible();
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event("kandinsky-expand-sidebar"))); // the layout is shared by the run
  }
});
