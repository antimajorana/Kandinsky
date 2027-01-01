import { test, expect } from "@playwright/test";
import { homeLogFixture, openHomeLog } from "./home-log";

// Obsidian's default ("Strict line breaks" off, as in the user's vault): a newline inside a paragraph shows in rendered
// Markdown — here the OCR plugin's callout under a capture in Today's log, whose lines ran together before.
test("a newline inside a paragraph shows in rendered Markdown, as in Obsidian", async ({ page, request }) => {
  const fixture = await homeLogFixture(request);
  try {
    await fixture.write("- 12:00 from a friend\n  > [!ocr] Text in shot.png\n  > line one of the screenshot\n  > line two of the screenshot\n");
    await page.goto("/");
    const log = await openHomeLog(page);
    const body = log.locator(".callout-body", { hasText: "line one of the screenshot" });
    await expect(body).toBeVisible({ timeout: 15_000 });
    await expect(body.locator("br")).toHaveCount(1);
  } finally { await fixture.restore(); }
});

// `> [!x]-` is folded in Obsidian's reading view (and `+` open but foldable): the OCR plugin's text stays out of the way
test("a callout marked - is folded and opens by its title", async ({ page, request }) => {
  const fixture = await homeLogFixture(request);
  try {
    await fixture.write("- 12:05 a folded one\n  > [!ocr]- Text in fold.png\n  > the folded words\n");
    await page.goto("/");
    const log = await openHomeLog(page);
    const title = log.locator("summary.callout-title", { hasText: "Text in fold.png" });
    await expect(title).toBeVisible({ timeout: 15_000 });
    const words = log.getByText("the folded words");
    await expect(words).toBeAttached();
    await expect(words).toBeHidden();
    await title.click();
    await expect(words).toBeVisible();
  } finally { await fixture.restore(); }
});
