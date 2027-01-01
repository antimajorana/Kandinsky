import { test, expect } from "@playwright/test";
import { homeLogFixture, openHomeLog } from "./home-log";

// A rendered note hydrates only once the file index is in: before it, `![[x.svg]]` can only be guessed beside the
// note. Hold back the index while opening the folded log so this race is exercised even on a fast test vault.
const H = { "x-kandinsky": "1" };
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#345"/></svg>`;

test("Home's log picture kept in another folder is fetched from there, never guessed beside the log", async ({ page, request }) => {
  const fixture = await homeLogFixture(request);
  const dir = fixture.path.slice(0, fixture.path.lastIndexOf("/"));
  const kept = `${dir}/early-probe-files/early-probe.svg`;

  const guessed: string[] = [];
  page.on("request", (q) => { if (decodeURIComponent(q.url()).includes(`${dir}/early-probe.svg`)) guessed.push(q.url()); });
  let releaseIndex!: () => void;
  const heldIndex = new Promise<void>((resolve) => { releaseIndex = resolve; });
  await page.route((url) => url.pathname === "/api/files" && !url.searchParams.has("under"), async (route) => {
    await heldIndex;
    await route.continue();
  });
  try {
    await fixture.write("- 09:00 Early home embed\n  ![[early-probe.svg]]\n");
    const image = await request.put(`/api/raw?path=${encodeURIComponent(kept)}`, { headers: H, data: SVG });
    expect(image.ok()).toBe(true);
    await page.goto("/");
    const log = await openHomeLog(page);
    const img = log.locator("li.log-entry", { hasText: "Early home embed" }).locator("img.embed-img");
    await expect(img).toBeAttached();
    await expect(img).not.toHaveAttribute("src", /\S/);
    releaseIndex();
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    expect(guessed).toEqual([]);
  } finally {
    releaseIndex();
    await fixture.restore();
    await request.post(`/api/fs/trash?path=${encodeURIComponent(`${dir}/early-probe-files`)}`, { headers: H });
  }
});
