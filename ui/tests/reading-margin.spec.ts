import { test, expect, type Page } from "@playwright/test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { WS } from "../playwright.config";

const source = "notes/reading-margin-source.md";
const target = "notes/reading-margin-target.md";
const fill = (n: number) => Array.from({ length: n }, (_, i) => `Paragraph ${i + 1}.`).join("\n\n");

type EditorProbe = {
  open(path: string, line?: number): void;
  editor(): { path: string; ranges: { from: number; to: number }[] } | null;
};
const selection = (page: Page) => page.evaluate(() => (window as unknown as { __kandinsky: EditorProbe }).__kandinsky.editor()?.ranges);

async function openSource(page: Page, line?: number) {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.evaluate(({ path, line }) => (window as unknown as { __kandinsky: EditorProbe }).__kandinsky.open(path, line), { path: source, line });
  return page.locator(`.cm-editor[data-note="${source}"]:visible`);
}

test.beforeEach(async ({ request }) => {
  for (const [path, text] of [
    [target, "# Reference\n\nOpening paragraph.\n\n## In the margin\n\nRead this section with $x^2$.\n\n## Next section\n\nOutside the preview."],
    [source, `# Source\n\n${fill(24)}\n\nRetain selection.\n\n[[reading-margin-target#In the margin|Reference section]]\n\n[Opening](./reading-margin-target.md)\n\n\`[[reading-margin-target#Next section]]\`\n\n${fill(64)}`],
  ]) {
    const response = await request.put("/api/file", { headers: { "x-kandinsky": "1" }, data: { path, text } });
    expect(response.ok()).toBe(true);
  }
});

test.afterEach(() => {
  for (const path of [source, target]) rmSync(join(WS, path), { force: true });
});

test("pinning a linked section keeps the source selection, scroll and active tab", async ({ page }) => {
  const editor = await openSource(page, 51);
  const content = editor.locator(".cm-content");
  await content.getByText("Retain selection.").dblclick();
  const link = content.locator(".cm-hmd-internal-link", { hasText: "Reference section" });
  await link.hover();
  const card = page.getByTestId("hover-preview");
  await expect(card).toContainText("Read this section");
  const before = await selection(page);
  expect(before?.some((range) => range.from < range.to)).toBe(true);
  const scroll = editor.locator(".cm-scroller");
  const top = await scroll.evaluate((el) => el.scrollTop);
  expect(top).toBeGreaterThan(0);

  await card.getByRole("button", { name: "Pin to reading margin" }).click();
  const margin = page.getByRole("complementary", { name: "Reading margin" });
  await expect(margin).toContainText("Read this section");
  await expect(margin.locator(".katex")).toBeVisible();
  await expect(margin).not.toContainText("Outside the preview");
  await expect(card).toBeHidden();
  await expect(content).toBeFocused();
  expect(await selection(page)).toEqual(before);
  await expect.poll(() => scroll.evaluate((el, before) => Math.abs(el.scrollTop - before), top)).toBeLessThan(3);

  await page.keyboard.press("Escape");
  await expect(margin).toBeHidden();
  expect(await selection(page)).toEqual(before);
});

test("the keyboard can read the link under the caret and return to it", async ({ page }) => {
  const editor = await openSource(page, 51);
  const content = editor.locator(".cm-content");
  await content.locator(".cm-hmd-internal-link", { hasText: "Reference section" }).click({ modifiers: ["Alt"] });
  const before = await selection(page);
  await page.keyboard.press("Alt+Shift+Enter");
  const margin = page.getByTestId("reading-margin");
  await expect(margin).toContainText("Read this section");
  await expect(margin.getByRole("button", { name: "Close reading margin" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(margin).toBeHidden();
  await expect(content).toBeFocused();
  expect(await selection(page)).toEqual(before);
});

test.describe("touch", () => {
  test.use({ viewport: { width: 390, height: 760 }, hasTouch: true });

  test("page actions open a linked note in a bottom sheet", async ({ page }) => {
    const editor = await openSource(page);
    await expect(editor).toBeVisible();
    await page.getByRole("button", { name: "Page tools" }).tap();
    const actions = page.getByTestId("editor-more-btn");
    const choose = async () => {
      await actions.tap();
      await page.getByRole("menuitem", { name: "Linked notes…" }).tap();
      await expect(page.getByRole("menuitem", { name: /Next section/ })).toHaveCount(0);
      await page.getByRole("menuitem", { name: /reading-margin-target\.md#In the margin/ }).tap();
    };
    await choose();
    const sheet = page.getByRole("dialog", { name: "Reading margin" });
    await expect(sheet).toContainText("Read this section");
    expect(await sheet.boundingBox()).toMatchObject({ width: 390 });
    await sheet.getByRole("button", { name: "Close reading margin" }).tap();
    await expect(sheet).toBeHidden();
    await expect(actions).toBeFocused();

    await choose();
    await sheet.getByRole("button", { name: "Open note" }).tap();
    await expect(sheet).toBeHidden();
    await expect(page.locator(`.cm-editor[data-note="${target}"]:visible .cm-content`)).toContainText("Read this section");
  });
});
