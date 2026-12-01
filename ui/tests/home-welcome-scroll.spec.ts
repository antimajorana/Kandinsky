import { test, expect } from "@playwright/test";
import { openFile } from "./open";

// Regression test for K10: Home capture auto-focus must not scroll past the Getting started row.
const H = { "x-kandinsky": "1" };

test("K10: Home opens at scrollTop 0 with Getting started in viewport while capture keeps focus", async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await request.put("/api/file", {
    headers: H,
    data: {
      path: "Wel.page",
      text: "title: Today\nrows:\n  - [welcome]\n  - [greeting]\n  - [capture]\n",
    },
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, "Wel.page");
  const pane = page.locator(".page-pane").filter({ visible: true }).first();
  await expect(pane.getByRole("heading", { name: "Getting started" })).toBeVisible();
  await page.waitForTimeout(450);
  await expect(pane.getByRole("heading", { name: "Getting started" })).toBeInViewport();
  const scrollTop = await pane.locator(".scroll").evaluate((el) => el.scrollTop);
  expect(scrollTop).toBe(0);
  await expect(pane.getByTestId("capture")).toBeFocused();
});
