import { test, expect } from "@playwright/test";

// The explorer on a touch screen (the Boox: "the file explorer from the web also needs some tweaking for
// touchscreens"): a tap opens, with accessible places, creation and row actions.
const H = { "x-kandinsky": "1" };
test.use({ hasTouch: true });

test("touch: folders and files open with a tap and actions fit a narrow pane", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: "touch-test/inner/tapped.md", text: "# Tapped\n\nopened by a tap\n" } });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.keyboard.press("F1");
  await page.keyboard.type("the explorer");
  await page.getByTestId("palette").getByText("Files: the explorer (vault, SSH hosts, servers)", { exact: true }).first().click();
  const pane = page.locator(".explorer");
  const row = (name: string) => pane.locator(".x-row", { has: page.locator(".label", { hasText: new RegExp(`^${name.replace(/[.]/g, "\\.")}$`) }) });
  expect((await row("touch-test").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await row("touch-test").tap();
  await row("inner").tap();
  expect(await row("tapped.md").getAttribute("draggable")).toBe("false");

  await page.setViewportSize({ width: 560, height: 900 });
  const places = page.getByRole("dialog", { name: "Places" });
  await expect(places).toHaveCount(0);
  await pane.getByRole("button", { name: "Places" }).tap();
  await expect(places.locator(".place.on")).toBeVisible();
  await page.keyboard.press("Escape");

  // The folder header has one line of controls.
  const bar = pane.locator(".bar");
  await expect(bar.getByRole("button", { name: "New folder" })).toBeHidden();
  const mids = await bar.locator(":scope > :visible:not(.crumbs)").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }));
  expect(Math.max(...mids) - Math.min(...mids), "one line of controls").toBeLessThan(12);
  await bar.getByRole("button", { name: "New or upload" }).tap();
  await expect(page.getByRole("menuitem", { name: "New folder" })).toBeVisible();
  await page.keyboard.press("Escape");

  await row("tapped.md").getByRole("button", { name: "Actions for tapped.md" }).tap();
  await expect(page.getByRole("menuitem", { name: /^Open/ }).first()).toBeVisible();
  await page.keyboard.press("Escape");

  await row("tapped.md").tap();
  await expect(page.getByText("opened by a tap")).toBeVisible();
});
