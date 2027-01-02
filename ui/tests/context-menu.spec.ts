import { test, expect } from "@playwright/test";
import { openFile } from "./open";

// "improve the right click modals in general, more responsive": the one menu component
// (components/ContextMenu.svelte) — keys move in it, it stays inside the window, rows have icons.
test("a tab's menu: arrows and a letter move, it stays in a small window, Esc closes", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 420 });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, "journal.md");
  const tab = page.locator(".dv-tab", { hasText: "journal" });
  await tab.click({ button: "right" });
  const menu = page.getByRole("menu"), focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.label ?? "");
  await expect(menu).toBeVisible();
  const first = await focused();
  expect(first, "the first row has the keys at once").toMatch(/Pin/);
  await expect(menu.locator('[data-label="Close"] svg')).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  expect(await focused()).not.toBe(first);
  const reveal = menu.locator('[data-label="Reveal in file tree"]');
  await reveal.hover();
  await expect(reveal).toBeFocused();
  await page.keyboard.press("End");
  // Wait for pointer enter/leave events caused by the menu scrolling under the mouse.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  expect(await focused()).toBe("Close"); // the last row, after "Move to Trash…" (a note's tab deletes it)
  await page.keyboard.press("ArrowDown"); // wraps
  expect(await focused()).toBe(first);
  await page.keyboard.press("r");
  expect(await focused()).toBe("Reveal in file tree");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(tab, "Esc closed the menu and nothing else").toBeVisible();

  // opened at the bottom edge, the menu flips up instead of leaving the window
  const edge = page.viewportSize()!;
  // A real MouseEvent carries the edge coordinates.
  await tab.evaluate((el, at) => el.dispatchEvent(new MouseEvent("contextmenu", { clientX: at.x, clientY: at.y, bubbles: true, cancelable: true })), { x: edge.width - 5, y: edge.height - 5 });
  await expect(menu).toBeVisible();
  const box = (await menu.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(edge.height);
  expect(box.x + box.width).toBeLessThanOrEqual(edge.width);
  await page.setViewportSize({ width: 780, height: 360 });
  await expect.poll(async () => {
    const resized = await menu.boundingBox();
    return !!resized && resized.x + resized.width <= 780 && resized.y + resized.height <= 360;
  }).toBe(true);
  // Enter runs the row that has the keys ("Reveal in file tree": nothing of the shared fixture changes)
  await page.keyboard.press("r");
  expect(await focused()).toBe("Reveal in file tree");
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await expect(tab, "not pinned, not closed").toBeVisible();
});

// The app's own menu where no part has one (lib/app-menu.ts): never the WebView's (its Back left the app).
test("a right-click with no menu of its own gets the app's: commands on bare ground, the clipboard in a field", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.locator("footer.status").click({ button: "right", position: { x: 4, y: 4 } });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: /Command palette/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await page.keyboard.press("Control+Shift+F");
  const field = page.getByRole("textbox", { name: "Search", exact: true }).first();
  await field.fill("hello");
  await field.click({ button: "right" });
  await expect(menu.getByRole("menuitem", { name: /^Paste/ })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /^Select all/ })).toBeVisible();
});
