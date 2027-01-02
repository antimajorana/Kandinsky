import { test, expect, type APIRequestContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WS } from "../playwright.config";
import { runCommand } from "./open";

const H = { "x-kandinsky": "1" };

// The sidebar's Open section lists a lone tab only with vertical tabs; the config is shared by every spec of the run, so it is
// put back after the test, whatever its outcome.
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
const FILE = ".kandinsky/bookmarks.yaml";

// A bookmark whose file was moved or deleted said nothing and opened a blank "new file";
// a bookmarked heading that was renamed opened the note at the top without a word.
test("Bookmarks: a gone file is reported (and can be removed), a gone heading is said", async ({ page, request }) => {
  const put = (text: string) => request.put("/api/file", { headers: H, data: { path: FILE, text } });
  await put("pins: []\nbookmarks:\n  - notes/side-gone-away.md\n  - {path: notes/hubbard.md, heading: Nowhere}\n");
  await verticalTabs(request);
  try {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    // the bookmarks are the sidebar's Favorites
    const list = page.getByTestId("sidebar").locator('section[aria-label="Favorites"]');
    await list.getByText("side-gone-away").click();
    const gone = page.locator(".toast", { hasText: "The bookmarked file is gone" });
    await expect(gone).toContainText("notes/side-gone-away.md");
    await expect(page.getByTestId("sidebar").getByTestId("open-tabs").locator(".pane-row", { hasText: "side-gone-away" })).toHaveCount(0);

    await list.getByText(/Nowhere/).click();
    await expect(page.locator(".toast", { hasText: "Heading not found" })).toBeVisible();
    await expect(page.locator(".cm-content").first()).toContainText("Energy");

    await gone.getByRole("button", { name: "Remove bookmark" }).click();
    await expect(list.getByText("side-gone-away")).toHaveCount(0);
    await expect.poll(() => readFileSync(join(WS, FILE), "utf8")).not.toContain("side-gone-away");
  } finally {
    await put("pins: []\nbookmarks: []\n");
  }
});

// With none kept, "Bookmarks: open…" offers adding one instead of a row Enter does nothing on.
test("Bookmarks: open… with none kept leads into adding one", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: FILE, text: "pins: []\nbookmarks: []\n" } });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await runCommand(page, "Bookmarks: open", "Bookmarks: open…");
  const bar = page.getByTestId("palette");
  await expect(bar.locator(".item.sel")).toContainText("No bookmarks yet: add one…");
  await page.keyboard.press("Enter");
  await expect(bar.getByRole("textbox")).toHaveAttribute("placeholder", /^Bookmark this tab or heading/);
  await page.keyboard.press("Escape");
});


test("Favorites can be reordered from the keyboard and persist", async ({ page, request }) => {
  const put = (text: string) => request.put("/api/file", { headers: H, data: { path: FILE, text } });
  await put("pins: []\nbookmarks:\n  - notes/hubbard.md\n  - notes/side-gone-away.md\n");
  try {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    const list = page.getByTestId("sidebar").locator('section[aria-label="Favorites"]');
    const options = list.getByRole("button", { name: "Options for side-gone-away" });
    await options.focus();
    await options.press("Enter");
    await page.getByRole("menuitem", { name: "Move up" }).press("Enter");
    await expect(list.locator(".fav-row")).toHaveText(["side-gone-away", "hubbard"]);
    await expect(options).toBeFocused();
    await expect.poll(() => readFileSync(join(WS, FILE), "utf8")).toMatch(/side-gone-away[\s\S]*hubbard/);
    await page.reload();
    await expect(list.locator(".fav-row")).toHaveText(["side-gone-away", "hubbard"]);
    await list.locator(".fav-row").first().dragTo(list.locator(".fav-row").last());
    await expect(list.locator(".fav-row")).toHaveText(["hubbard", "side-gone-away"]);
    await expect.poll(() => readFileSync(join(WS, FILE), "utf8")).toMatch(/hubbard[\s\S]*side-gone-away/);
  } finally {
    await put("pins: []\nbookmarks: []\n");
  }
});

test("pins share one row with the same favorite, preserving headings, aliases and order", async ({ page, request }) => {
  const put = (text: string) => request.put("/api/file", { headers: H, data: { path: FILE, text } });
  await put(`pins: [notes/hubbard.md]
bookmarks:
  - notes/first.md
  - notes/hubbard.md
  - notes/last.md
  - {path: notes/hubbard.md, heading: Energy}
  - {path: notes/hubbard.md, title: Alias}
`);
  try {
    await page.goto("/");
    const sidebar = page.getByTestId("sidebar");
    const pin = sidebar.getByTestId("pins").getByRole("option", { name: "hubbard" });
    const favorites = sidebar.locator(".fav-row");
    await expect(pin).toBeVisible();
    await expect(favorites).toHaveText(["first", "last", "hubbard › Energy", "Alias"]);
    await sidebar.getByRole("button", { name: "Options for last", exact: true }).press("Enter");
    await page.getByRole("menuitem", { name: "Move up" }).press("Enter");
    await expect(favorites).toHaveText(["last", "first", "hubbard › Energy", "Alias"]);
    await pin.click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "Remove from Favorites" })).toBeVisible();
    await page.getByRole("menuitem", { name: "Unpin" }).click();
    await expect(favorites).toHaveText(["last", "first", "hubbard", "hubbard › Energy", "Alias"]);
    await expect.poll(() => readFileSync(join(WS, FILE), "utf8")).toContain("pins: []");
  } finally {
    await put("pins: []\nbookmarks: []\n");
  }
});
