import { test, expect } from "@playwright/test";
import { verticalTabs } from "./vertical";
import { shownName } from "../src/lib/paths";
const H = { "x-kandinsky": "1" };
const put = (r: import("@playwright/test").APIRequestContext, path: string, text: string) => r.put("/api/file", { headers: H, data: { path, text } });

async function openFile(page: import("@playwright/test").Page, name: string) {
  await page.keyboard.press("Control+p");
  await page.keyboard.type(name);
  await expect(page.getByTestId("palette").getByText(shownName(name), { exact: true }).first()).toBeVisible();
  await page.keyboard.press("Enter");
}

// From the user's own list (round 31) — each a thing they hit in the desktop app.
test("tree: a folder holding the open file stays collapsed; rows keep their alignment", async ({ page, request }) => {
  await put(request, "pol/a-very-long-folder-name-that-would-squeeze-the-row/pol-reveal-target.md", "x\n");
  await put(request, "pol/some-file-with-a-really-really-long-name-for-the-row.py", "x = 1\n");
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, "pol-reveal-target.md");
  await page.keyboard.press("Meta+Shift+f");
  const dir = page.locator('.row[data-path="pol/a-very-long-folder-name-that-would-squeeze-the-row"]');
  await expect(dir).toBeVisible(); // revealed
  await dir.click(); // collapse
  await page.waitForTimeout(400);
  await expect(page.locator('.row[data-path="pol/a-very-long-folder-name-that-would-squeeze-the-row/pol-reveal-target.md"]')).toHaveCount(0);
  // a file row and a folder row at the same depth put their icons at the same x
  const x = (sel: string) => page.locator(sel).locator(".ico").evaluate((e) => Math.round(e.getBoundingClientRect().left));
  expect(await x('.row[data-path="pol/some-file-with-a-really-really-long-name-for-the-row.py"]'))
    .toBe(await x('.row[data-path="pol/a-very-long-folder-name-that-would-squeeze-the-row"]'));
});

test.describe("vertical sidebar tabs", () => {
  verticalTabs(test);
  test("tabs: two files with the same name say which folder; Today survives a tab switch", async ({ page, request }) => {
    await put(request, "pol/one/averages.tsv", "a\tb\n1\t2\n");
    await put(request, "pol/two/averages.tsv", "a\tb\n3\t4\n");
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await page.keyboard.press("Control+p"); await page.keyboard.type("one averages"); await page.waitForTimeout(400); await page.keyboard.press("Enter");
    await page.keyboard.press("Control+p"); await page.keyboard.type("two averages"); await page.waitForTimeout(400); await page.keyboard.press("Enter");
    const sb = page.getByTestId("sidebar");
    await expect(sb.getByTestId("open-tabs").locator(".pane-row", { hasText: "averages.tsv" }).locator(".pane-hint")).toHaveText(["one", "two"]);
    await sb.getByTestId("apps").getByRole("button", { name: "Home", exact: true }).click(); // Home is an app at the top
    await expect(page.getByText("Finish the GW notes.")).toBeVisible(); // blocks still there after the switch
    await expect(page.getByTestId("capture")).toBeVisible();
  });
});

test("dragging from a prompt onto its backdrop keeps the draft until a deliberate outside click", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  const button = page.getByTestId("sidebar").getByRole("button", { name: "New note" });
  await button.press("Enter");
  const prompt = page.getByRole("dialog", { name: "New note" });
  const input = prompt.getByRole("textbox");
  await input.fill("Unfinished title");
  const form = await prompt.locator("form").boundingBox();
  await page.mouse.move(form!.x + 8, form!.y + 8);
  await page.mouse.down();
  await page.mouse.move(8, 8, { steps: 4 });
  await page.mouse.up();
  await expect(input).toHaveValue("Unfinished title");
  await page.mouse.click(8, 8);
  await expect(prompt).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("rail shortcuts and the sidebar divider work without a mouse", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  const sidebar = page.getByTestId("sidebar");
  const rail = sidebar.getByRole("navigation", { name: "Primary" });
  const search = rail.getByRole("button", { name: "Search", exact: true });
  await search.press("End");
  await expect(rail.getByRole("button", { name: "Settings" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(search).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(rail.getByRole("button", { name: "New note" })).toBeFocused();
  await expect(page.locator(".rail-hint")).toHaveText("New note");
  await page.keyboard.press("Escape");
  await expect(page.locator(".rail-hint")).toBeHidden();
  const divider = sidebar.getByRole("separator", { name: "Resize sidebar" });
  await divider.press("Home");
  await expect(divider).toHaveAttribute("aria-valuenow", "180");
  await divider.press("Shift+ArrowRight");
  await expect(sidebar).toHaveCSS("width", "212px");
  await divider.press("Enter");
  await expect(sidebar).toHaveCSS("width", "252px");
  await expect(page.getByText("Finish the GW notes.")).toBeVisible();
});
