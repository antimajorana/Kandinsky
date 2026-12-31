import { test, expect, type Page } from "@playwright/test";
import { textPdf } from "./fixtures/pdf";

// The PDF pane's toolbar and keys (panes/Pdf.svelte): the page box, the find bar, keys after the find bar closes.
const H = { "x-kandinsky": "1" };
const DIR = "pdf-ux-test";
const PATH = `${DIR}/ux.pdf`;
const PAGES = [["The quantum dot model", "quantum again"], ["A second page of quantum text"], ["The last page"]];

test.beforeAll(async ({ request }) => {
  await request.put("/api/file", { headers: H, data: { path: PATH, text: textPdf(PAGES.map((lines) => ({ lines }))) } });
});
// each test starts with no marks: the PDF's note, where they are kept, taken away
test.beforeEach(async ({ request }) => {
  await request.post(`/api/fs/trash?path=${encodeURIComponent(`${DIR}/ux.md`)}`, { headers: H }).catch(() => {});
});
test.afterAll(async ({ request }) => {
  await request.post(`/api/fs/trash?path=${encodeURIComponent(DIR)}`, { headers: H }).catch(() => {});
});

async function openPdf(page: Page) {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("kandinsky.pdf")) localStorage.removeItem(k); });
  await page.request.post("/api/cmd/open", { headers: H, data: { args: { path: PATH } } });
  const pane = page.locator(".pdf-pane").last();
  await expect(pane.locator(".pager .faint")).toHaveText("/ 3", { timeout: 20000 });
  await expect(pane.locator('.page[data-page-number="1"] .textLayer span').first()).toBeAttached({ timeout: 20000 });
  return pane;
}

test.describe("phone PDF controls", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("zoom stays together and annotation tools open on demand", async ({ page }) => {
    const pane = await openPdf(page);
    const tools = pane.getByRole("toolbar", { name: "Annotation tools" });
    await expect(tools).toBeHidden();
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const decrease = pane.getByRole("button", { name: "Zoom out" });
      const increase = pane.getByRole("button", { name: "Zoom in" });
      await expect(increase).toBeInViewport();
      await expect.poll(() => pane.locator(".reader-controls").evaluate((el) => el.clientHeight), "two rows leave room to read").toBeLessThan(110);
      await expect(decrease).toBeInViewport();
      await expect.poll(async () => Math.abs((await increase.boundingBox())!.y - (await decrease.boundingBox())!.y)).toBeLessThan(2);
      await expect.poll(() => pane.locator(".reader-controls").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
    await pane.getByRole("button", { name: "Annotate" }).click();
    await expect(tools.getByRole("button", { name: "Pen / stylus" })).toBeVisible();
    await pane.getByRole("button", { name: "Annotate" }).click();
    await expect(tools).toBeHidden();
  });
});

test("the page box shows the page reached, not what was typed", async ({ page }) => {
  const pane = await openPdf(page);
  const box = pane.locator(".page-in");
  await box.fill("3");
  await box.press("Enter");
  await expect(box).toHaveValue("3");
  // past the end, on the last page already: no page change, the box still says 3
  await box.fill("99");
  await box.press("Enter");
  await expect(box).toHaveValue("3");
  // not a number: stays where it is
  await box.fill("abc");
  await box.press("Enter");
  await expect(box).toHaveValue("3");
  // left half-typed: the page being read comes back
  await box.fill("2x");
  await box.blur();
  await expect(box).toHaveValue("3");
});

test("Escape closes the find bar, clears its matches, and the pane's keys work again", async ({ page }) => {
  const pane = await openPdf(page);
  await pane.locator('.page[data-page-number="1"]').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+f");
  await expect(pane.locator(".findbar input")).toBeFocused();
  await page.keyboard.type("quantum");
  await expect(pane.locator(".findLayer > div").first()).toBeAttached();
  await page.keyboard.press("Escape");
  await expect(pane.locator(".findbar")).toHaveCount(0);
  await expect(pane.locator(".findLayer > div")).toHaveCount(0);
  await page.keyboard.press("d");
  await expect(pane.locator(".viewer-container")).toHaveClass(/dark/);
});

test("the find button closes the bar and its matches with it", async ({ page }) => {
  const pane = await openPdf(page);
  const btn = pane.getByRole("button", { name: "Find" });
  await btn.click();
  await pane.locator(".findbar input").fill("quantum");
  await expect(pane.locator(".findLayer > div").first()).toBeAttached();
  await btn.click();
  await expect(pane.locator(".findbar")).toHaveCount(0);
  await expect(pane.locator(".findLayer > div")).toHaveCount(0);
});

test("Escape on the page closes an open find bar", async ({ page }) => {
  const pane = await openPdf(page);
  await pane.locator('.page[data-page-number="1"]').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+f");
  await page.keyboard.type("quantum");
  await pane.locator('.page[data-page-number="1"]').click({ position: { x: 5, y: 5 } });
  await expect(pane.locator(".findbar input")).not.toBeFocused();
  await expect(pane.locator(".findLayer > div").first()).toBeAttached();
  // the click on the page took the keys from the find box: D is the pane's, not the query's
  await page.keyboard.press("d");
  await expect(pane.locator(".viewer-container")).toHaveClass(/dark/);
  await expect(pane.locator(".findbar input")).toHaveValue("quantum");
  await page.keyboard.press("Escape");
  await expect(pane.locator(".findbar")).toHaveCount(0);
  await expect(pane.locator(".findLayer > div")).toHaveCount(0);
});

test("the picked mark's bar follows its mark when the page is zoomed", async ({ page }) => {
  const id = "m-uxzoom01";
  await page.request.post(`/api/pdf-marks?pdf=${encodeURIComponent(PATH)}`, { headers: H, data: [{ op: "put", mark: { id, page: 1, version: 1, color: "#FFE066", kind: "highlight", quads: [[72, 696, 250, 716]] } }] });
  const pane = await openPdf(page);
  const hl = pane.locator(`.page[data-page-number="1"] svg.kandinsky-marks [data-mark="${id}"]`);
  await expect(hl).toBeAttached({ timeout: 20000 });
  const c = (await hl.boundingBox())!;
  await page.mouse.click(c.x + c.width / 2, c.y + c.height / 2);
  const bar = pane.getByTestId("pdf-mark-bar");
  await expect(bar).toBeVisible();
  // the gap between the mark's bottom and the bar's top stays the same however the page is scaled
  // while a zoom re-renders the page the mark is redrawn and has no box for a moment: NaN, and the poll tries again
  const gap = async () => {
    const [b, m] = [await bar.boundingBox(), await hl.boundingBox()];
    return b && m ? b.y - (m.y + m.height) : NaN;
  };
  const before = await gap();
  expect(before).not.toBeNaN();
  await pane.getByRole("button", { name: "Zoom in" }).click();
  await pane.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(gap, { timeout: 15000 }).toBeCloseTo(before, 0);
});

test("a click on a page gives it the keys: PageDown scrolls it, Ctrl+= zooms it", async ({ page }) => {
  const pane = await openPdf(page);
  const view = pane.locator(".viewer-container");
  await pane.locator('.page[data-page-number="1"]').click({ position: { x: 5, y: 5 } });
  const top = await view.evaluate((e) => e.scrollTop);
  await page.keyboard.press("PageDown");
  await expect.poll(() => view.evaluate((e) => e.scrollTop)).toBeGreaterThan(top + 100);
  // the page zoomed, not the tab's text
  const uiScale = () => page.evaluate(() => getComputedStyle(document.querySelector(".pdf-pane")!).getPropertyValue("--ui-scale"));
  const scaled = await uiScale();
  await page.keyboard.press("Control+=");
  await expect(pane.locator(".zoom-label")).toHaveText(/%$/);
  expect(await uiScale()).toBe(scaled);
  // a press with a tool that takes the press (the pen) gives the keys too
  const pen = pane.getByRole("button", { name: "Pen / stylus" });
  await expect(pen).toHaveAttribute("aria-keyshortcuts", "P");
  await pen.click();
  await pane.locator('.page[data-page-number="1"]').click({ position: { x: 300, y: 300 } });
  await page.keyboard.press("v");
  await expect(pane.locator(".tool.on")).toHaveAttribute("title", "Select (V)");
});

test("two pages side by side: the page box names the left one", async ({ page }) => {
  const pane = await openPdf(page);
  const more = pane.getByLabel("More PDF actions");
  const spread = pane.getByRole("button", { name: "Two pages" });
  await expect(spread).toBeHidden();
  await more.press("Enter");
  await spread.click();
  await expect(spread).toBeHidden();
  await expect(pane.locator(".spreadRow")).toHaveCount(2);
  await expect(pane.locator(".page-in")).toHaveValue("1");
  await pane.locator(".page-in").fill("3");
  await pane.locator(".page-in").press("Enter");
  await expect(pane.locator(".page-in")).toHaveValue("3");
});

test("a slow pinch (small Ctrl+wheel steps) zooms the page, a step at a time", async ({ page }) => {
  const pane = await openPdf(page);
  const label = pane.locator(".zoom-label");
  const view = pane.locator(".viewer-container");
  const box = (await view.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 100);
  const scale = () => pane.locator(".pdfViewer").evaluate((e) => Number(getComputedStyle(e).getPropertyValue("--s")));
  const before = await scale();
  await page.keyboard.down("Control");
  for (let i = 0; i < 30; i++) { await page.mouse.wheel(0, -1); await page.waitForTimeout(10); }
  await page.keyboard.up("Control");
  await expect(label).toHaveText(/%$/);
  await expect.poll(scale).toBeGreaterThan(before * 1.05);
});

test("a PDF just opened takes the keys: PageDown scrolls it with no click first", async ({ page }) => {
  const pane = await openPdf(page);
  const view = pane.locator(".viewer-container");
  await expect(view).toBeFocused();
  const top = await view.evaluate((e) => e.scrollTop);
  await page.keyboard.press("PageDown");
  await expect.poll(() => view.evaluate((e) => e.scrollTop)).toBeGreaterThan(top + 100);
  // a click in its own page box keeps the focus there
  await pane.locator(".page-in").click();
  await page.waitForTimeout(100);
  await expect(pane.locator(".page-in")).toBeFocused();
});

test("find says when nothing matches, once every page is searched", async ({ page }) => {
  const pane = await openPdf(page);
  await page.keyboard.press("Control+f");
  const info = pane.locator(".findbar .faint");
  await page.keyboard.type("nowhere");
  await expect(info).toHaveText("No match");
  await pane.getByRole("textbox", { name: "Find in document" }).fill("quantum");
  await expect(info).toHaveText("1/3");
});

test("the Marks list: a click picks its mark and points it out; a filter whose last mark is gone falls back to All", async ({ page }) => {
  const hl = "m-uxlist01", st = "m-uxlist02";
  await page.request.post(`/api/pdf-marks?pdf=${encodeURIComponent(PATH)}`, { headers: H, data: [
    { op: "put", mark: { id: hl, page: 2, version: 1, color: "#FFE066", kind: "highlight", quads: [[72, 696, 250, 716]] } },
    { op: "put", mark: { id: st, page: 1, version: 1, color: "#FF6B6B", kind: "stamp", stamp: "check", at: [300, 500] } },
  ] });
  const pane = await openPdf(page);
  await pane.locator(".toolbar").getByRole("button", { name: "Marks", exact: true }).click();
  const list = pane.getByRole("navigation", { name: "Marks" });
  await list.locator('.mark[data-kind="highlight"]').click();
  const drawn = pane.locator(`svg.kandinsky-marks [data-mark="${hl}"]`);
  await expect(drawn).toHaveClass(/kandinsky-flash-mark/);
  await expect(drawn).toBeInViewport();
  await expect(pane.getByTestId("pdf-mark-bar")).toContainText("Highlight");
  // filtered to the stamps, then the only stamp deleted: the list shows every mark again
  await list.getByRole("button", { name: "Stamps" }).click();
  await expect(list.locator(".mark")).toHaveCount(1);
  await page.request.post(`/api/pdf-marks?pdf=${encodeURIComponent(PATH)}`, { headers: H, data: [{ op: "remove", id: st }] });
  await expect(list.getByRole("button", { name: "Stamps" })).toHaveCount(0, { timeout: 20000 });
  await expect(list.locator(".mark").first()).toBeVisible();
  await expect(list.getByRole("button", { name: /^All/ })).toHaveClass(/on/);
});

test("rapid bookmark toggles each use the result of the previous save", async ({ page }) => {
  const pane = await openPdf(page);
  const writes: string[] = [];
  let releaseFirstWrite!: () => void;
  const firstWrite = new Promise<void>((resolve) => { releaseFirstWrite = resolve; });
  await page.route("**/api/pdf-marks?*", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const [change] = request.postDataJSON() as { op: string }[];
      writes.push(change.op);
      if (writes.length === 1) await firstWrite;
    }
    await route.continue();
  });

  await pane.locator(".viewer-container").focus();
  try {
    await page.keyboard.press("b");
    await expect.poll(() => writes).toEqual(["put"]);
    await page.keyboard.press("b");
    await page.keyboard.press("b");
  } finally {
    releaseFirstWrite();
  }
  await expect.poll(() => writes).toEqual(["put", "remove", "put"]);
  await pane.getByRole("button", { name: "Marks", exact: true }).click();
  await expect(pane.getByRole("navigation", { name: "Marks" }).locator('.mark[data-kind="bookmark"]')).toHaveCount(1);
});

for (const theme of ["light", "dark"] as const) test(`the find bar and its matches in the ${theme} theme`, async ({ page }) => {
  await page.route("**/api/config", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch(), body = await res.json();
    body.config.ui.theme = theme;
    await route.fulfill({ response: res, json: body });
  });
  const pane = await openPdf(page);
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
  await page.keyboard.press("Control+f");
  await page.keyboard.type("quantum");
  await expect(pane.locator(".findbar .faint")).toHaveText("1/3");
  // the matches' colours come from the theme's tokens, not fixed values
  const bg = await pane.locator(".findLayer > div").first().evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(bg).not.toBe("rgba(0, 0, 0, 0)");
  await page.screenshot({ path: `test-results/pdf-find-${theme}.png` });
});

// Where you are, in the PDF's note (lib/pdf-reading.ts): the phone's properties, read on opening, written after a page
// is held; a PDF without a note gets none from reading it.
test("the place is the note's: opened at its page, the page held written back; no note is made by reading", async ({ page }) => {
  const NOTE = `${DIR}/ux.md`;
  const pane = await openPdf(page);
  await pane.locator(".page-in").fill("3");
  await pane.locator(".page-in").press("Enter");
  await page.waitForTimeout(9000); // past the hold (NOTE_AFTER_MS)
  expect((await page.request.get(`/api/file?path=${encodeURIComponent(NOTE)}`, { headers: H })).ok(), "reading made no note").toBe(false);

  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  await page.request.put("/api/file", { headers: H, data: { path: NOTE, text: `---\nreading_page: 2\nlast_read: ${now}\n---\n` } });
  const again = await openPdf(page);
  await expect(again.locator(".page-in")).toHaveValue("2");
  await again.locator(".page-in").fill("3");
  await again.locator(".page-in").press("Enter");
  await expect.poll(async () => (await (await page.request.get(`/api/file?path=${encodeURIComponent(NOTE)}`, { headers: H })).json()).text, { timeout: 15000 })
    .toMatch(/reading_page: '?3'?[\s\S]*progress: '?100%'?/);
});

test("a page's right-click: the mark under it (its link, delete it), the page's link and bookmark", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const st = "m-uxmenu01";
  await page.request.post(`/api/pdf-marks?pdf=${encodeURIComponent(PATH)}`, { headers: H, data: [
    { op: "put", mark: { id: st, page: 1, version: 1, color: "#FF6B6B", kind: "stamp", stamp: "check", at: [300, 500] } },
  ] });
  const pane = await openPdf(page);
  const drawn = pane.locator(`svg.kandinsky-marks [data-mark="${st}"]`);
  await expect(drawn).toBeAttached({ timeout: 20000 });
  // the mark's group has no box of its own to click: its drawing's middle, by the pointer
  const onMark = async () => {
    const b = await drawn.evaluate((g) => { const r = g.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.click(b.x, b.y, { button: "right" });
  };
  await onMark();
  const menu = page.getByRole("menu");
  for (const name of [/^Copy link to the mark/, /^Delete the mark/, /^Copy link to page 1/, /^Bookmark page 1/, /^Open with/]) await expect(menu.getByRole("menuitem", { name })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("pdf-page-menu.png") });
  await menu.getByRole("menuitem", { name: /^Copy link to the mark/ }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain(`${PATH}#page=1&annotation=${st}`);
  await onMark();
  await page.getByRole("menu").getByRole("menuitem", { name: /^Delete the mark/ }).click();
  await expect(drawn).toHaveCount(0);
  // away from any mark: the page's own rows, for the page clicked
  await pane.locator('.page[data-page-number="1"]').click({ button: "right", position: { x: 30, y: 30 } });
  await expect(page.getByRole("menu").getByRole("menuitem", { name: /mark/i })).toHaveCount(1); // only "Bookmark page 1"
  await page.getByRole("menu").getByRole("menuitem", { name: /^Bookmark page 1/ }).click();
  await pane.locator(".toolbar").getByRole("button", { name: "Marks", exact: true }).click();
  await expect(pane.getByRole("navigation", { name: "Marks" }).locator('.mark[data-kind="bookmark"]')).toHaveCount(1);
});
