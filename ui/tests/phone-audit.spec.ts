import { test, expect, type Page } from "@playwright/test";

// Regression tests for phone layout & first-paint fixes (K11, K12, K13, K14).
const H = { "x-kandinsky": "1" };

async function openPhoneNote(page: Page, name: string) {
  const palette = page.getByTestId("palette");
  await expect(async () => {
    if (!(await palette.isVisible())) await page.keyboard.press("Meta+e");
    await expect(palette).toBeVisible({ timeout: 800 });
  }).toPass({ timeout: 8000 });
  const input = palette.locator("input");
  await input.fill(name);
  await expect(page.locator("[data-testid=palette-item].sel")).toContainText(name.replace(/\.md$/, ""));
  await input.press("Enter");
  await expect(page.locator(".phone-top .title")).toContainText(name.replace(/\.md$/, ""));
}

test.describe("phone browser (375x812, touch)", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test("K11: opening a note or switching tabs does not auto-focus the editor on a phone browser", async ({ page, request }) => {
    await request.put("/api/file", { headers: H, data: { path: "notes/phone-read.md", text: "# Phone Read\n\nParagraph for reading.\n" } });
    await request.put("/api/file", { headers: H, data: { path: "notes/phone-other.md", text: "# Phone Other\n\nSecond note.\n" } });
    await page.goto("/");
    await expect(page.locator(".phone-bar")).toBeVisible();
    await openPhoneNote(page, "phone-read.md");
    await expect(page.locator(".cm-content").first()).toBeVisible();
    await page.waitForTimeout(200);
    await expect(page.locator(".cm-content").first()).not.toBeFocused();
    const editableFocused = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return Boolean(a && (a.isContentEditable || a.tagName === "TEXTAREA" || a.tagName === "INPUT"));
    });
    expect(editableFocused).toBe(false);

    // Switch away and back (onDidActiveChange path)
    await openPhoneNote(page, "phone-other.md");
    await page.locator(".phone-bar button", { hasText: "Tabs" }).click();
    await page.locator(".sheet .tab", { hasText: "phone-read" }).locator(".pick").click();
    await expect(page.locator(".cm-content", { hasText: "Paragraph for reading." }).first()).toBeVisible();
    await page.waitForTimeout(200);
    await expect(page.locator(".cm-content").first()).not.toBeFocused();
  });

  test("K12: Home does not flash empty dashboard or 'Home' title while Home.page is loading", async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    await page.route("**/api/file?path=Home.page*", async (route) => {
      await held;
      await route.continue();
    });
    try {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await expect(page.locator(".page-pane")).toBeVisible({ timeout: 25_000 });
      await expect(page.locator(".page-pane .empty")).toHaveCount(0);
      const titleWhileLoading = await page.locator(".page-pane .page-title").textContent();
      expect(titleWhileLoading?.trim()).not.toBe("Home");
    } finally {
      release();
    }
    await expect(page.locator(".page-pane .page-title")).toHaveText("Today");
  });

  test("K13: phone bottom bar Files/Search/Home do not inflate the Tabs count or sheet", async ({ page, request }) => {
    await request.put("/api/file", { headers: H, data: { path: "notes/phone-tab-count.md", text: "# Tab Count\n" } });
    await page.goto("/");
    await expect(page.locator(".phone-bar")).toBeVisible();
    const count = page.locator(".phone-bar .count");
    const n0 = Number(await count.textContent());
    for (const label of ["Files", "Search", "Home"]) {
      await page.locator(".phone-bar button", { hasText: label }).click();
      await expect(count).toHaveText(String(n0));
    }
    await openPhoneNote(page, "phone-tab-count.md");
    await expect(count).toHaveText(String(n0 + 1));
    await page.locator(".phone-bar button", { hasText: "Tabs" }).click();
    await expect(page.locator(".sheet .tab", { hasText: /^Files$/ })).toHaveCount(0);
    await expect(page.locator(".sheet .tab", { hasText: /^Search$/ })).toHaveCount(0);
  });

  test("K14: backlinks footer segments stay single-line without horizontal overflow at 375px", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".phone-bar")).toBeVisible();
    await openPhoneNote(page, "Topic.md");
    const head = page.locator(".backlinks .head");
    await expect(head).toBeVisible();
    expect(await head.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    const froms = head.locator(".from");
    const count = await froms.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const box = (await froms.nth(i).boundingBox())!;
      const lh = await froms.nth(i).evaluate((el) => {
        const s = getComputedStyle(el);
        const parsed = parseFloat(s.lineHeight);
        return Number.isFinite(parsed) ? parsed : parseFloat(s.fontSize) * 1.4;
      });
      expect(box.height).toBeLessThanOrEqual(lh * 1.6);
    }
  });
});

test("K11 desktop: opening a note still focuses the editor on desktop", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: "notes/desk-focus.md", text: "# Desk Focus\n" } });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.evaluate(() => (window as unknown as { __kandinsky: { open(p: string): void } }).__kandinsky.open("notes/desk-focus.md"));
  await expect(page.locator(".cm-content").first()).toBeFocused();
});
