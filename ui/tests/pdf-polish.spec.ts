import { test, expect, type Page } from "@playwright/test";
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { WS } from "../playwright.config";
import { writePdf } from "./fixtures/pdf";

// Named links always run with generated PDFs. Optional large-paper checks
// copy their fixtures from KANDINSKY_TEST_PAPERS when available.
const PAPERS = process.env.KANDINSKY_TEST_PAPERS ?? "";
const PHD_PAPER = join(PAPERS, "georges1996dynamical");
const PDF = "pdfs/polish.pdf";
// the Georges scan has no link annotations; this thesis has ~1000 (references, equations, figures)
const LINKED = join(PAPERS, "najeraocampostudy");
const LINKED_PDF = "pdfs/linked.pdf";
const H = { "x-kandinsky": "1" };
async function openPdf(page: Page, path = PDF) {
  await page.request.post("/api/cmd/open", { headers: H, data: { args: { path } } });
  const pane = page.locator(".pdf-pane").last();
  await expect(pane.locator(".pdfViewer .page canvas").first()).toBeVisible({ timeout: 20000 });
  if (path === PDF) await expect(pane.locator(".pager .faint")).toHaveText("/ 113");
  return pane;
}
const pageNo = (pane: ReturnType<Page["locator"]>) => pane.locator(".page-in").inputValue();

async function prepare(page: Page, engine?: "pdfium" | "pdfjs") {
  if (engine) await page.route("**/api/config", async route => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch(), body = await response.json();
    body.config.pdf.engine = engine;
    await route.fulfill({ response, json: body });
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("kandinsky.pdf")) localStorage.removeItem(k); });
  // the tabs earlier specs left (the layout outlives a test's browser) closed: a PDF tab of theirs, coming back on a
  // reload, would save its own place over this one's
  await page.evaluate(() => { const a = (window as unknown as { __kandinsky: { panes(): { id: string }[]; close(id: string): void } }).__kandinsky; for (const p of a.panes()) a.close(p.id); });
}

// Exercise both /GoTo and /Dest annotations through an actual child node. Some
// PDFs also put /Names on the root next to /Kids. PDFium ignores the children
// in that nonstandard case, so verify the selectable pdf.js reader handles it.
function namedLinksPdf(mixedRoot: boolean) {
  // 1 catalog, 2 pages, 3 font, 4 and 5 destination name tree, then pairs of page + stream.
  const objects = [
    "<</Type/Catalog/Pages 2 0 R/Names<</Dests 4 0 R>>>>",
    "<</Type/Pages/Count 3/Kids[6 0 R 8 0 R 10 0 R]>>",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    `<</Kids[5 0 R]${mixedRoot ? "/Names[(appendix)[8 0 R/Fit]]" : ""}>>`,
    "<</Limits[(equation)(reference)]/Names[(equation)[6 0 R/XYZ 0 792 0](reference)<</D[10 0 R/XYZ 0 792 0]>>]>>",
  ];
  ["See reference", "Other page", "Back to equation"].forEach((label, i) => {
    const body = `BT /F1 18 Tf 72 700 Td (${label}) Tj ET`;
    const dest = i === 0 ? "/A<</S/GoTo/D(reference)>>" : "/Dest(equation)";
    const links = i === 1 ? "" : `/Annots[<</Type/Annot/Subtype/Link/Rect[72 696 240 720]/Border[0 0 0]${dest}>>]`;
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 3 0 R>>>>/Contents ${7 + 2 * i} 0 R${links}>>`, `<</Length ${body.length}>>\nstream\n${body}\nendstream`);
  });
  return writePdf(objects);
}

for (const [engine, mixedRoot] of [["pdfium", false], ["pdfjs", false], ["pdfjs", true]] as const) {
  test(`internal links follow named destinations in ${engine}${mixedRoot ? " with mixed root" : ""}`, async ({ page, request }) => {
    const path = `pdfs/named-${engine}-${mixedRoot ? "mixed" : "tree"}.pdf`;
    const put = await request.put("/api/file", { headers: H, data: { path, text: namedLinksPdf(mixedRoot) } });
    expect(put.ok()).toBe(true);
    try {
      await prepare(page, engine);
      const pane = await openPdf(page, path);
      await expect(pane.locator(".title .engine")).toHaveCount(engine === "pdfjs" ? 1 : 0);
      await expect(pane.locator(".page-in")).toHaveValue("1");
      for (const [from, to] of [[1, 3], [3, 1]]) {
        const link = pane.locator(`.page[data-page-number="${from}"] .linkLayer > a[href="#"]`);
        await link.click();
        await expect(pane.locator(".page-in")).toHaveValue(String(to));
        await expect(pane.locator(`.page[data-page-number="${to}"] .canvasWrapper > canvas:not(.detail)`)).toBeInViewport();
      }
    } finally {
      await request.post(`/api/fs/trash?path=${encodeURIComponent(path)}`, { headers: H });
    }
  });
}

function installPaper(folder: string, target: string) {
  const name = readdirSync(folder).find(f => f.toLowerCase().endsWith(".pdf"));
  if (!name) throw Error(`No PDF in ${folder}`);
  mkdirSync(join(WS, "pdfs"), { recursive: true });
  copyFileSync(join(folder, name), join(WS, target));
}

test("internal links in the linked thesis jump inside the paper with pdf.js", async ({ page }) => {
  test.skip(!PAPERS || !existsSync(LINKED), "needs najeraocampostudy in KANDINSKY_TEST_PAPERS");
  installPaper(LINKED, LINKED_PDF);
  await prepare(page, "pdfjs");
  const pane = await openPdf(page, LINKED_PDF);
  // page 20 of the thesis carries 20 link annotations (mutool show … pages/20/Annots)
  await pane.locator(".page-in").fill("20"); await pane.locator(".page-in").press("Enter");
  const link = pane.locator('.page[data-page-number="20"] .linkLayer > a[href="#"]').first();
  await expect(link).toBeAttached({ timeout: 10000 });
  const before = await pageNo(pane);
  await link.click();
  await expect.poll(() => pageNo(pane)).not.toBe(before);
});

test.describe("large paper", () => {
  test.skip(!PAPERS || !existsSync(PHD_PAPER), "needs georges1996dynamical in KANDINSKY_TEST_PAPERS");
  test.beforeAll(() => installPaper(PHD_PAPER, PDF));
  test.beforeEach(async ({ page }) => prepare(page));

  test("page thumbnails: lazy, click jumps, the current page is marked", async ({ page }) => {
    const pane = await openPdf(page);
    await pane.getByRole("button", { name: "Pages", exact: true }).click();
    const thumbs = pane.locator(".thumbs .thumb");
    await expect(thumbs).toHaveCount(113);
    await thumbs.nth(6).click();
    await expect.poll(() => pageNo(pane)).toBe("7");
    await expect(pane.locator(".thumb.on")).toHaveAttribute("data-page", "7");
    // lazy: the first pages are drawn, the far ones not yet
    await expect(thumbs.nth(0).locator("canvas[data-rendered]")).toHaveCount(1);
    await expect(thumbs.nth(110).locator("canvas[data-rendered]")).toHaveCount(0);
  });

  test("reopening a PDF returns to the page that was being read", async ({ page }) => {
    let pane = await openPdf(page);
    await pane.locator(".page-in").fill("42");
    await pane.locator(".page-in").press("Enter");
    await expect.poll(() => pageNo(pane)).toBe("42");
    await page.waitForTimeout(700); // the position is saved 400 ms after the last move
    await page.reload();
    await page.getByText("Finish the GW notes.").waitFor();
    pane = await openPdf(page);
    await expect.poll(() => pageNo(pane), { timeout: 8000 }).toBe("42");
  });

  test("zoom keys act on the page, not the app; Ctrl+0 fits the width", async ({ page }) => {
    const pane = await openPdf(page);
    await pane.locator(".viewer-container").click({ position: { x: 30, y: 30 } });
    const uiScale = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ui-scale"));
    await page.keyboard.press("Control+=");
    await expect(pane.locator(".zoom-label")).not.toHaveText("Fit");
    await page.keyboard.press("Control+-");
    await page.keyboard.press("Control+0");
    await expect(pane.locator(".zoom-label")).toHaveText("Fit");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ui-scale"))).toBe(uiScale);
  });

  test("dark pages toggle (D) and stay on for the next PDF", async ({ page }) => {
    const pane = await openPdf(page);
    await pane.locator(".viewer-container").click({ position: { x: 30, y: 30 } });
    await page.keyboard.press("d");
    await expect(pane.locator(".viewer-container.dark")).toHaveCount(1);
    const filter = await pane.locator(".pdfViewer .page .canvasWrapper").first().evaluate((e) => getComputedStyle(e).filter);
    expect(filter).toContain("invert");
    expect(await page.evaluate(() => localStorage.getItem("kandinsky.pdf.dark"))).toBe("1");
  });

  test("a pen stroke is saved into the PDF's note as it is made, and Ctrl+Z takes it back", async ({ page }) => {
    const pane = await openPdf(page);
    const pg = pane.locator(".pdfViewer .page").first();
    const box = (await pg.boundingBox())!;
    const y0 = Math.max(box.y, 80) + 40; // the page is taller than the viewport: draw in its visible top
    const stroke = async (dy: number) => {
      await page.mouse.move(box.x + box.width * 0.3, y0 + dy); await page.mouse.down();
      for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.02), y0 + dy + (i % 2) * 8);
      await page.mouse.up();
    };
    // the saved ink is drawn from the note's marks over the page (lib/pdf-marks.ts)
    const ink = pane.locator('.page[data-page-number="1"] svg.kandinsky-marks [data-kind="ink"]');
    await pane.getByTitle("Pen / stylus (P)").click();
    await stroke(0);
    await pane.getByTitle("Select (V)").click(); // leaving the pen saves what it holds
    await expect(ink).toHaveCount(1, { timeout: 20000 });
    await page.keyboard.press("Control+z");
    await expect(pane.locator(".status")).toContainText("Mark taken back");
    await expect(ink).toHaveCount(0, { timeout: 20000 });
  });

  test("the reader's styles stay inside the viewer: the collapsed left bar keeps its width", async ({ page }) => {
    const pane = await openPdf(page);
    // the reader's own text layer
    await expect(pane.locator(".textLayer").first()).toHaveCSS("position", "absolute");
    // a global `.sidebar { min-width: 180px }` (pdf.js's, once) widened the collapsed bar
    const bar = page.getByTestId("sidebar");
    if ((await bar.getAttribute("class"))?.includes("wide")) await page.getByTestId("sidebar-toggle").click();
    await page.mouse.move(900, 400);
    await expect.poll(async () => (await bar.boundingBox())!.width).toBeLessThan(60);
    await page.getByTestId("sidebar-toggle").click();
  });
});
