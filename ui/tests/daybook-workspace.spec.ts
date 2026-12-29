import { test, expect } from "@playwright/test";
import { openFile } from "./open";

test("note contents jump to a section, and reading choices lead back to page actions", async ({ page, request }) => {
  const headers = { "x-kandinsky": "1" };
  const path = "notes/Section navigation.md";
  const text = "# Study\n\n" + "An observation.\n\n".repeat(90) + "## Methods\n\nCompare both samples.\n";
  expect((await request.put("/api/file", { headers, data: { path, text } })).ok()).toBe(true);
  try {
    await page.goto("/");
    await openFile(page, path);
    await expect(page.locator(".cm-content")).toBeVisible();
    await page.getByRole("button", { name: /Contents of Section navigation/ }).click();
    await page.getByRole("menuitem", { name: /Methods/ }).click();
    await expect(page.locator(".cm-activeLine")).toContainText("Methods");
    await expect(page.locator(".cm-activeLine")).toBeInViewport();

    await page.getByTestId("editor-more-btn").click();
    const layout = page.getByRole("menuitem", { name: /Reading layout/ });
    await layout.press("Enter");
    await expect(page.getByRole("menuitem", { name: /backlinks/i })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Back to page actions" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(layout).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();
    await expect(page.getByTestId("editor-more-btn")).toBeFocused();
  } finally {
    await request.post("/api/fs/trash", { headers, params: { path } });
  }
});

test("Settings hides note statistics, groups quick actions and returns focus after clearing a search", async ({ page }) => {
  await page.goto("/");
  await openFile(page, "hubbard.md");
  await expect(page.getByTestId("sb-words")).toBeVisible();
  await page.keyboard.press("Meta+,");
  await page.getByTestId("settings-nav-appearance").click();
  await expect(page.getByTestId("sb-words")).toBeHidden();
  const actions = page.locator("details.quick-actions");
  await expect(actions.getByRole("button").first()).toBeHidden();
  await actions.locator("summary").press("Enter");
  await expect(actions.getByRole("button").first()).toBeVisible();
  const search = page.getByPlaceholder("Search settings…");
  await search.fill("accent selection");
  await page.getByRole("button", { name: "Clear settings search" }).press("Enter");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(actions).toBeVisible();
});
