import { test, expect } from "@playwright/test";
import { homeLogFixture, openHomeLog } from "./home-log";

// A capture's picture in the day's log is a thumbnail: the capture writes `![[x|160]]`, Home draws the line with its time in a column and the picture
// small, and the log note keeps the entry and its picture on the timeline, the markdown under the caret quieted.
const H = { "x-kandinsky": "1" };
const TALL = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="900"><rect width="400" height="900" fill="#345"/></svg>`;

test("a captured picture is a thumbnail on Home and in the log note; the log line is drawn as a timeline", async ({ page, request }) => {
  const fixture = await homeLogFixture(request);
  const dir = fixture.path.slice(0, fixture.path.lastIndexOf("/"));
  const picture = "thumb-probe.svg";
  const attachment = "thumb-probe.txt";
  const title = "Screenshot for the thumbnail test";
  try {
    await fixture.write("");
    const capture = async (text: string) => {
      const saved = await request.post("/api/capture", { headers: H, data: { text } });
      expect(saved.ok()).toBe(true);
      expect((await saved.json()).path).toBe(fixture.path);
    };
    await capture("thumb probe #shots");
    for (const [file, contents] of [[picture, TALL], [attachment, "a\n".repeat(400)]]) {
      const saved = await request.put(`/api/raw?path=${encodeURIComponent(`${dir}/${file}`)}`, { headers: H, data: contents });
      expect(saved.ok()).toBe(true);
    }
    await capture(`${title}\n![[${picture}]]\n![[${attachment}]]`);
    const text = await (await request.get(`/api/file?path=${encodeURIComponent(fixture.path)}`, { headers: H })).json();
    expect(text.text).toContain(`![[${picture}|160]]\n  ![[${attachment}]]`);

    await page.goto("/");
    const log = await openHomeLog(page);
    const entry = log.locator("li.log-entry", { hasText: title });
    await expect(entry.locator(".log-time")).toHaveText(/^\d{1,2}:\d{2}$/);
    await expect(log.locator("li.log-entry", { hasText: "thumb probe" }).locator(".tag")).toHaveText("#shots");
    const img = entry.locator(`img.embed-img[alt="${picture}"]`);
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalHeight)).toBeGreaterThan(0);
    const box = (await img.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(141);
    expect(box.height).toBeLessThanOrEqual(141);
    await expect(entry.locator(".file-card")).toBeVisible(); // the attachment is a card

    await log.getByRole("button", { name: "Open the log", exact: true }).click();
    const editor = page.locator(`.live-cm[data-note="${fixture.path}"]`);
    const noteImg = editor.locator(`.cm-log-more img.cm-embed-image[alt="${picture}"]`);
    await expect(noteImg).toBeVisible();
    await expect.poll(() => noteImg.evaluate((el: HTMLImageElement) => el.naturalHeight)).toBeGreaterThan(0);
    expect((await noteImg.boundingBox())!.height).toBeLessThanOrEqual(161);
    await expect(editor.locator(".cm-log-more .cm-embed-chip", { hasText: attachment })).toBeVisible(); // the attachment is a chip
    // The caret on the entry shows the list marker. The time stays in its column.
    const line = editor.locator(".cm-line.cm-log-entry", { hasText: title });
    await line.click();
    await expect(line.locator(".cm-log-src")).toHaveText("- ");
    await expect(line.locator(".cm-log-time")).toBeVisible();
  } finally {
    await fixture.restore();
    for (const f of [picture, attachment]) await request.post(`/api/fs/trash?path=${encodeURIComponent(`${dir}/${f}`)}`, { headers: H });
  }
});
