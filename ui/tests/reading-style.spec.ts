import { test, expect } from "@playwright/test";
import { openFile } from "./open";
import { vaultLook } from "./look";

test("reading style previews are temporary until applied and available from Settings", async ({ page, request }) => {
  const headers = { "x-kandinsky": "1" };
  const read = async () => (await (await request.get("/api/config", { headers })).json()).config;
  const before = await read();
  await vaultLook(page);
  try {
    await page.goto("/");
    await openFile(page, "journal.md");
    const dialog = page.getByRole("dialog", { name: "Reading style" });
    const show = async () => {
      await page.getByTestId("editor-more-btn").click();
      await page.getByRole("menuitem", { name: /Reading layout/ }).click();
      await page.getByRole("menuitem", { name: /Reading style/ }).click();
    };
    await show();
    await dialog.getByLabel("Typeface").selectOption("Georgia");
    await dialog.getByRole("button", { name: "Warm paper" }).click();
    await expect(dialog.locator("article")).toHaveCSS("font-family", /Georgia/);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect((await read()).editor.prose_font).toBe(before.editor.prose_font);
    await show();
    await dialog.getByLabel("Typeface").selectOption("Georgia");
    await dialog.getByRole("slider", { name: "Text size" }).press("End");
    await dialog.getByRole("button", { name: "Apply" }).click();
    await expect(dialog).toHaveCount(0);
    expect((await read()).editor).toMatchObject({ prose_font: "Georgia", prose_font_size: 28 });
    await page.keyboard.press("Meta+,");
    await page.getByTestId("settings-nav-appearance").click();
    await page.getByRole("button", { name: /Preview reading style/ }).click();
    await expect(dialog.getByLabel("Typeface")).toHaveValue("Georgia");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(dialog.getByRole("button", { name: "Apply" })).toBeVisible();
    expect(await dialog.locator("section").evaluate(s => s.scrollWidth <= s.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");
  } finally { await request.put("/api/config", { headers, data: before }); }
});
