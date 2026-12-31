import { expect, test } from "@playwright/test";

function pause() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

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

test("a slower filenames reply cannot clear text, and a previous query cannot replace newer hits", async ({ page }) => {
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
    await input.fill("hubbard");
    await expect(pane.locator(".file-hit").first()).toContainText(/hubbard/i);
    const stale = page.waitForResponse(r => r.url().includes("/api/link-targets?q=quick"));
    aliases.release();
    await stale;
    await expect(pane.locator(".file-hit").first()).toContainText(/hubbard/i);
  } finally { names.release(); aliases.release(); }
});
