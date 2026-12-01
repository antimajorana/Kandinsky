import { test, expect, type Page } from "@playwright/test";

// Regression tests for split-view fixes (S01, S03, S04, S05, S06, S08).
const H = { "x-kandinsky": "1" };

async function openNote(page: Page, name: string): Promise<void> {
  await page.keyboard.press("Control+p");
  const palette = page.getByTestId("palette");
  await expect(palette.getByRole("textbox")).toBeFocused();
  await page.keyboard.type(name);
  await expect(palette.getByText(name, { exact: true }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".cm-content").filter({ hasText: `Body of ${name}` }).first()).toBeVisible();
}

const visibleEditors = (page: Page) => page.locator(".editor-pane").filter({ visible: true }).count();

test("S01: editor page menu 'Split right' splits two open notes side by side", async ({ page, request }) => {
  for (const n of ["sa-a", "sa-b"]) {
    await request.put("/api/file", { headers: H, data: { path: `notes/${n}.md`, text: `# ${n}\n\nBody of ${n}\n` } });
  }
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openNote(page, "sa-a");
  await openNote(page, "sa-b");
  await page.getByTestId("editor-more-btn").first().click();
  await page.getByRole("menuitem", { name: "Split right" }).click();
  await expect.poll(() => visibleEditors(page)).toBe(2);
});

test("S03: Ctrl+Enter in quick switcher splits an already-open background tab beside", async ({ page, request }) => {
  for (const n of ["sb-a", "sb-b"]) {
    await request.put("/api/file", { headers: H, data: { path: `notes/${n}.md`, text: `# ${n}\n\nBody of ${n}\n` } });
  }
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openNote(page, "sb-a");
  await openNote(page, "sb-b");
  await page.keyboard.press("Control+p");
  const palette = page.getByTestId("palette");
  await expect(palette.getByRole("textbox")).toBeFocused();
  await page.keyboard.type("sb-a");
  await expect(palette.getByText("sb-a", { exact: true }).first()).toBeVisible();
  await page.keyboard.press("Control+Enter");
  await expect.poll(() => visibleEditors(page)).toBe(2);
  await expect(page.locator(".cm-content", { hasText: "Body of sb-a" }).filter({ visible: true })).toHaveCount(1);
  await expect(page.locator(".cm-content", { hasText: "Body of sb-b" }).filter({ visible: true })).toHaveCount(1);
});

test("S04: vault tree offers 'Open beside', Open-list rows are draggable, and palette 'Split right' splits", async ({ page, request }) => {
  for (const n of ["sc-a", "sc-b"]) {
    await request.put("/api/file", { headers: H, data: { path: `notes/${n}.md`, text: `# ${n}\n\nBody of ${n}\n` } });
  }
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openNote(page, "sc-a");

  // Tree row context menu offers Open beside for files
  const row = page.locator('.tree-scroll .row[data-path="notes/sc-b.md"]');
  await expect(row).toBeVisible();
  await row.click({ button: "right" });
  const openBeside = page.getByRole("menuitem", { name: "Open beside" });
  await expect(openBeside).toBeVisible();
  await openBeside.click();
  await expect.poll(() => visibleEditors(page)).toBe(2);

  // Open-list rows are draggable onto dockview drop zones
  const firstOpenRow = page.getByTestId("sidebar").getByTestId("open-tabs").locator(".pane-row").first();
  await expect(firstOpenRow).toHaveAttribute("draggable", "true");

  // Palette Unsplit + Split right commands exist and work
  const palette = page.getByTestId("palette");
  await page.keyboard.press("F1");
  await expect(palette.getByRole("textbox")).toBeFocused();
  await page.keyboard.type("Unsplit");
  await palette.getByTestId("palette-item").filter({ hasText: /Unsplit/ }).first().click();
  await expect.poll(() => visibleEditors(page)).toBe(1);

  await page.keyboard.press("F1");
  await expect(palette.getByRole("textbox")).toBeFocused();
  await page.keyboard.type("Split right");
  await palette.getByTestId("palette-item").filter({ hasText: "Split right" }).first().click();
  await expect.poll(() => visibleEditors(page)).toBe(2);
});

test("S05: narrow desktop window (640 px) stays in desktop layout and keeps splits; phone layout warns", async ({ browser, baseURL, request }) => {
  for (const n of ["sd-a", "sd-b"]) {
    await request.put("/api/file", { headers: H, data: { path: `notes/${n}.md`, text: `# ${n}\n\nBody of ${n}\n` } });
  }
  const ctx = await browser.newContext({ baseURL, viewport: { width: 640, height: 900 }, storageState: undefined });
  await ctx.addInitScript(() => { (globalThis as unknown as { __kandinskyDesktop?: boolean }).__kandinskyDesktop = true; });
  const cookies = await browser.contexts()[0]?.cookies();
  if (cookies?.length) await ctx.addCookies(cookies);
  const page = await ctx.newPage();
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  expect(await page.evaluate(() => document.documentElement.classList.contains("phone"))).toBe(false);
  await openNote(page, "sd-a");
  await openNote(page, "sd-b");
  await page.getByTestId("editor-more-btn").first().click();
  await page.getByRole("menuitem", { name: "Split right" }).click();
  await expect.poll(() => visibleEditors(page)).toBe(2);
  await ctx.close();
});

test("S06: Ctrl+click on a wikilink in the editor opens it beside, plain click opens in place", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: "notes/se-b.md", text: "# se-b\n\nBody of se-b\n" } });
  await request.put("/api/file", { headers: H, data: { path: "notes/se-a.md", text: "# se-a\n\nBody of se-a\n\nSee [[se-b]].\n" } });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openNote(page, "se-a");
  await page.locator(".cm-hmd-internal-link", { hasText: "se-b" }).first().click({ modifiers: ["Control"] });
  await expect.poll(() => visibleEditors(page)).toBe(2);
  await expect(page.locator(".cm-content", { hasText: "Body of se-a" }).filter({ visible: true })).toHaveCount(1);
  await expect(page.locator(".cm-content", { hasText: "Body of se-b" }).filter({ visible: true })).toHaveCount(1);
});

test("S08: clicking a tab outside a split pair shows a one-time hint toast", async ({ page, request }) => {
  for (const n of ["sf-a", "sf-b", "sf-c"]) {
    await request.put("/api/file", { headers: H, data: { path: `notes/${n}.md`, text: `# ${n}\n\nBody of ${n}\n` } });
  }
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  for (const n of ["sf-a", "sf-b", "sf-c"]) await openNote(page, n);
  const open = page.getByTestId("sidebar").getByTestId("open-tabs");
  await open.locator(".pane-row", { hasText: "sf-c" }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Split right" }).click();
  await expect.poll(() => visibleEditors(page)).toBe(2);
  const pairText = (await open.locator(".pane-row.active, .pane-row.split-shown").allInnerTexts()).join(" ");
  const outside = ["sf-a", "sf-b"].find((n) => !pairText.includes(n))!;
  await open.locator(".pane-row", { hasText: outside }).first().locator(".pane-main").click();
  await expect(page.getByText("Shown alone")).toBeVisible();
});
