import { expect, test, type Page } from "@playwright/test";
import { textPdf } from "./fixtures/pdf";

test.skip(!process.env.KANDINSKY_PERF, "opt in with KANDINSKY_PERF=1");
const headers = { "x-kandinsky": "1" };
const folder = "perf-media";
const count = 240;

// Use the application's real header-bearing fetch and blob URL path. The
// small synthetic images isolate the number of reads from server decode time.
async function pictures(page: Page) {
  const reads = new Set<string>();
  let running = 0, peak = 0;
  await page.route(/\/api\/(thumb|raw)\?/, async route => {
    const url = new URL(route.request().url());
    const path = url.searchParams.get("path") ?? "";
    if (!path.startsWith(folder + "/image-")) return route.continue();
    expect(route.request().headers()["x-kandinsky"]).toBe("1");
    reads.add(path);
    peak = Math.max(peak, ++running);
    await new Promise(resolve => setTimeout(resolve, 30));
    running--;
    await route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" fill="teal"/></svg>' });
  });
  return { reads, peak: () => peak };
}

for (const kind of ["note", "cards"] as const) {
  test(`${kind}: defer distant images and bound simultaneous reads`, async ({page, request}) => {
    const { reads, peak } = await pictures(page);
    const file = kind === "cards" ? "db/all.base" : folder + "/gallery.page";
    if (kind === "cards") {
      await page.route(/\/api\/base\?/, async route => {
        const response = await route.fetch();
        const data = await response.json();
        const view = data.views[0];
        view.kind = "cards";
        view.count = count;
        view.image = "note.cover";
        view.rows = Array.from({length: count}, (_, i) => {
          const path = `${folder}/card-${i}.md`;
          return {
            path, image: `${folder}/image-${i}.png`, group: null,
            cells: [{ t: "link", text: "card-" + i, path }, { t: "null" }],
            edit: [null, null], values: [null, null], is_list: [false, false],
          };
        });
        await route.fulfill({response, json: data});
      });
    } else {
      const path = folder + "/gallery.md";
      const text = Array.from({length: count}, (_, i) => `Picture ${i}\n\n![Photo ${i}](image-${i}.png)`).join("\n\n");
      await request.put("/api/file", {headers, data: {path, text}});
      await request.put("/api/file", {headers, data: {path: file, text: `title: Gallery\nrows:\n  - [{note: ${path}}]\n`}});
    }
    await page.goto("/?open=" + encodeURIComponent(file));
    const imgs = page.locator(kind === "cards" ? ".base-pane:visible .card .cover img" : `.markdown[data-note="${folder}/gallery.md"] img`);
    await expect(imgs).toHaveCount(count);
    const loaded = (i: number) => imgs.nth(i).evaluate((el: HTMLImageElement) => el.naturalWidth);
    await expect.poll(() => loaded(0)).toBeGreaterThan(0);
    expect(reads.has(`${folder}/image-${count-1}.png`)).toBe(false);
    // Markdown pictures without explicit dimensions expand as they load.
    // Keep the destination in view as their intrinsic heights become known.
    await expect.poll(() => imgs.last().evaluate((img: HTMLImageElement) => {
      img.scrollIntoView({block: "center"});
      return img.naturalWidth;
    }), {timeout: 10_000}).toBeGreaterThan(0);
    expect(peak()).toBeLessThanOrEqual(4);
    expect(reads.size).toBeLessThan(count / 2);
    console.log(`[perf] ${kind}: fetched ${reads.size}/${count} after jumping to the end, peak ${peak()} requests`);
    if (kind === "cards") {
      await page.evaluate(() => {
        window.print = () => {
          const imgs = document.querySelectorAll<HTMLImageElement>(".base-pane .card .cover img");
          document.body.dataset.printed = String([...imgs].filter(img => img.naturalWidth).length);
        };
      });
      await page.getByRole("button", {name: "Base file actions"}).click();
      await page.getByRole("menuitem", {name: "Export / Print…"}).click();
      await expect(page.locator("body")).toHaveAttribute("data-printed", String(count), {timeout: 20_000});
      expect(peak()).toBeLessThanOrEqual(4);
    }
  });
}

for (const action of ["timeout", "close"] as const) {
  test(`stalled pictures release their slots and cancel printing on ${action}`, async ({page, request}) => {
    const path = `${folder}/slow-${action}.md`, file = `${folder}/slow-${action}.page`;
    const text = [...Array.from({length: 4}, (_, i) => `![Slow](held-${i}.png)`), "![Ready](image-ready.png)"].join("\n\n");
    await request.put("/api/file", {headers, data: {path, text}});
    await request.put("/api/file", {headers, data: {path: file, text: `title: Slow pictures\nrows:\n  - [{note: ${path}}]\n`}});
    await page.clock.install();
    await pictures(page);
    await page.addInitScript(() => {
      const original = window.fetch;
      let held = 0, cancelled = 0;
      window.print = () => { document.body.dataset.printed = "yes"; };
      window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input), location.href);
        if (url.pathname !== "/api/raw" || !url.searchParams.get("path")?.startsWith("perf-media/held-")) return original(input, init);
        document.body.dataset.held = String(++held);
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => {
            document.body.dataset.cancelled = String(++cancelled);
            reject(new DOMException("Cancelled", "AbortError"));
          }, {once: true});
        });
      };
    });
    await page.goto("/?open=" + encodeURIComponent(file));
    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-held", "4", {timeout: 10_000});
    await page.locator(".page-pane:visible").getByRole("button", {name: "Page actions", exact: true}).first().click();
    await page.getByRole("menuitem", {name: "Share…"}).click();
    await page.getByRole("menuitem", {name: "Print or export…"}).click();
    if (action === "close") {
      await page.getByTestId("nav-home").click();
      await expect(page.getByText("Finish the GW notes.").first()).toBeVisible();
      await page.evaluate(id => (window as unknown as {__kandinsky: {close(id: string): void}}).__kandinsky.close(id), "page:" + file);
    } else {
      await page.clock.fastForward(15_100);
      await expect(page.getByText("Pictures are still loading. Try printing again in a moment.")).toBeVisible();
      await page.clock.fastForward(15_100);
      const last = page.locator(`.markdown[data-note="${path}"] img`).last();
      await expect.poll(() => last.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
    await expect(body).toHaveAttribute("data-cancelled", "4");
    await expect(body).not.toHaveAttribute("data-printed", "yes");
  });
}

test("a long PDF releases distant canvases and redraws revisited pages", async ({page, request}) => {
  test.setTimeout(60_000);
  const path = folder + "/long.pdf";
  const text = textPdf(Array.from({length: 256}, (_, i) => ({lines: [`Performance page ${i+1}`]})));
  await request.put("/api/file", {headers, data: {path, text}});
  await page.goto("/?open=" + encodeURIComponent(path));
  const pane = page.locator(".pdf-pane:visible").last();
  const input = pane.locator(".page-in");
  let peak = 0;
  for (const n of [1, 200, 32, 256, 1]) {
    await input.fill(String(n));
    await input.press("Enter");
    const target = pane.locator(`.pdfViewer .page[data-page-number="${n}"]`);
    await expect(target.locator(".canvasWrapper canvas").first()).toBeVisible({timeout: 15_000});
    await expect(target.locator(".textLayer")).toContainText("Performance page " + n);
    const mounted = await pane.locator(".pdfViewer .canvasWrapper canvas").count();
    peak = Math.max(peak, mounted);
    expect(mounted).toBeLessThan(12);
    if (n > 20) await expect(pane.locator('.page[data-page-number="1"] .canvasWrapper canvas')).toHaveCount(0);
  }
  console.log(`[perf] PDF: at most ${peak} canvases observed across 256 pages`);
});

test.afterAll(async ({request}) => {
  await request.post("/api/fs/trash?path=" + folder, {headers});
});
