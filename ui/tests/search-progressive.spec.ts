import { expect, test } from "@playwright/test";

function pause() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

for (const clear of [true, false]) test(`${clear ? "clearing" : "replacing"} an active search isolates its cancellation and late results`, async ({ page }) => {
  const slow = pause();
  const lanes = new Map<string, string>();
  await page.route(/\/api\/search\?/, async route => {
    const params = new URL(route.request().url()).searchParams;
    const query = params.get("q"), lane = params.get("lane");
    if (query === null || !lane || !["slowquery", "freshquery", ""].includes(query)) return route.continue();
    lanes.set(query, lane);
    if (query === "slowquery") await slow.wait;
    const lines = query ? [{ path: "db/l1.md", line: 5, text: query }] : [];
    await route.fulfill({ json: { files: [], lines, counts: {} } });
  });
  try {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").first().waitFor();
    await page.keyboard.press("Control+Shift+F");
    const pane = page.locator(".search-pane");
    const input = pane.getByLabel("Search", { exact: true });
    await input.fill("slowquery");
    await expect.poll(() => lanes.has("slowquery")).toBe(true);
    if (clear) {
      await input.clear();
      await expect.poll(() => lanes.get("")).toBe(lanes.get("slowquery"));
    }
    await input.fill("freshquery");
    await expect(pane.locator(".line-hit")).toContainText("freshquery");
    await expect.poll(() => lanes.get("")).toBe(lanes.get("slowquery"));
    expect(lanes.get("freshquery")).not.toBe(lanes.get(""));
    const late = page.waitForResponse(r => r.url().includes("/api/search?q=slowquery") && r.url().includes("lane="));
    slow.release();
    await late;
    await expect(pane.locator(".line-hit")).toContainText("freshquery");
  } finally { slow.release(); }
});

test("a failed content query can be retried without losing the text or reporting no matches", async ({ page }) => {
  let failed = false;
  await page.route(/\/api\/search\?/, async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("q") !== "tryagain") return route.continue();
    if (params.has("names")) return route.fulfill({ json: { files: [], lines: [], counts: {} } });
    if (!failed) {
      failed = true;
      return route.fulfill({ status: 503, json: { error: "Vault temporarily unavailable" } });
    }
    await route.fulfill({ json: { files: [], lines: [{ path: "db/l1.md", line: 5, text: "tryagain" }], counts: {} } });
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").first().waitFor();
  await page.keyboard.press("Control+Shift+F");
  const pane = page.locator(".search-pane");
  const input = pane.getByLabel("Search", { exact: true });
  await input.fill("tryagain");
  await expect(pane.getByRole("alert")).toContainText("Vault temporarily unavailable");
  await expect(pane).not.toContainText("No file has");
  await pane.getByRole("button", { name: "Try again" }).click();
  await expect(pane.locator(".line-hit")).toContainText("tryagain");
  await expect(input).toHaveValue("tryagain");
  await expect(pane.getByRole("alert")).toHaveCount(0);
});

test("filenames are usable before aliases and text arrive, keeping a keyboard choice across a page boundary", async ({ page }) => {
  const aliases = pause(), text = pause();
  const files = Array.from({ length: 60 }, (_, i) => `db/found-${i}.md`);
  files[49] = "db/l2.md";
  await page.route(/\/api\/search\?/, async route => {
    const q = new URL(route.request().url()).searchParams;
    if (q.get("q") !== "found") return route.continue();
    const names = q.get("names") === "true";
    if (!names) await text.wait;
    await route.fulfill({ json: { files, lines: names ? [] : [{ path: "db/l1.md", line: 5, text: "found in body" }], counts: {} } });
  });
  await page.route(/\/api\/link-targets\?/, async route => {
    if (new URL(route.request().url()).searchParams.get("q") !== "found") return route.continue();
    await aliases.wait;
    await route.fulfill({ json: [{ path: "db/other.md", alias: "Found" }] });
  });
  try {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").first().waitFor();
    await page.keyboard.press("Control+Shift+F");
    const pane = page.locator(".search-pane");
    const input = pane.getByLabel("Search", { exact: true });
    await input.fill("found");
    await expect(pane.locator(".file-hit")).toHaveCount(50);
    await input.evaluate(el => {
      for (let i = 0; i < 49; i++) el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    const chosen = pane.locator(".file-hit.sel");
    await expect(chosen).toHaveAttribute("data-path", "db/l2.md");
    aliases.release();
    await expect(pane.locator(".file-hit").first()).toHaveAttribute("data-path", "db/other.md");
    await expect(chosen).toHaveAttribute("data-path", "db/l2.md");
    text.release();
    await expect(pane.locator(".line-hit")).toContainText("found in body");
    await expect(chosen).toHaveAttribute("data-path", "db/l2.md");
    await input.press("Enter");
    await expect(page.locator('.live-cm[data-note="db/l2.md"]')).toBeVisible();
  } finally { aliases.release(); text.release(); }
});

test("the first highlighted match fits inside the narrow search dock", async ({ page }) => {
  const phrase = "A morning walk from the old lighthouse to the gardens along the coast.";
  await page.route(/\/api\/search\?/, route => {
    const q = new URL(route.request().url()).searchParams;
    if (q.get("q") !== "lighthouse") return route.continue();
    return route.fulfill({ json: { files: [], lines: q.has("names") ? [] : [{ path: "db/l1.md", line: 5, text: phrase }], counts: {} } });
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").first().waitFor();
  await page.keyboard.press("Control+Shift+F");
  const pane = page.locator(".search-pane");
  await pane.getByLabel("Search", { exact: true }).fill("lighthouse");
  const mark = pane.locator(".line-hit mark").first();
  await expect(mark).toHaveText("lighthouse");
  await expect.poll(() => mark.evaluate(el => {
    const area = el.parentElement!.getBoundingClientRect();
    return Array.from(el.getClientRects()).every(hit => hit.right <= area.right + 1 && hit.bottom <= area.bottom + 1);
  })).toBe(true);
});

test("a slower filenames reply cannot clear text, and a new query cancels the previous title lookup", async ({ page }) => {
  const names = pause();
  await page.route(/\/api\/search\?/, async route => {
    const q = new URL(route.request().url()).searchParams;
    if (q.get("q") !== "quick") return route.continue();
    const early = q.get("names") === "true";
    if (early) await names.wait;
    await route.fulfill({ json: { files: [], lines: early ? [] : [{ path: "db/l1.md", line: 5, text: "quick hit" }], counts: {} } });
  });
  const aliases = pause();
  await page.route(/\/api\/link-targets\?/, async route => {
    if (new URL(route.request().url()).searchParams.get("q") !== "quick") return route.continue();
    await aliases.wait;
    await route.fulfill({ json: [{ path: "db/other.md", alias: "Quick" }] });
  });
  try {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").first().waitFor();
    await page.keyboard.press("Control+Shift+F");
    const pane = page.locator(".search-pane");
    const input = pane.getByLabel("Search", { exact: true });
    await input.fill("quick");
    await expect(pane.locator(".line-hit")).toContainText("quick hit");
    const named = page.waitForResponse(r => r.url().includes("/api/search?") && r.url().includes("names=true"));
    names.release();
    await named;
    await expect(pane.locator(".line-hit")).toContainText("quick hit");
    const stale = page.waitForEvent("requestfailed", r => r.url().includes("/api/link-targets?q=quick"));
    await input.fill("hubbard");
    await expect(pane.locator(".file-hit").first()).toContainText(/hubbard/i);
    aliases.release();
    expect((await stale).failure()?.errorText).toMatch(/abort|cancel/i);
    await expect(pane.locator(".file-hit").first()).toContainText(/hubbard/i);
  } finally { names.release(); aliases.release(); }
});
