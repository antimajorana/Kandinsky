import { test, expect, type Page } from "@playwright/test";
import { openFile } from "./open";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { WS } from "../playwright.config";

const practice = "format-practice.md";
test.afterEach(() => {
  for (const dir of ["notes", ".kandinsky/cache/recovery/notes"]) rmSync(join(WS, dir, practice), {force:true});
});

// "A classic formatting bar for markdown (bold, lists, headings, link, table, to-do), optional":
// `[editor] format_bar`. Off by default; on, its buttons do what the keys do and the text keeps the keys.
const lastLine = (page: Page) => page.evaluate(() => (window as unknown as { __kandinsky: { editor(): { text: string } | null } }).__kandinsky.editor()?.text.trimEnd().split("\n").pop() ?? "");
const text = (page: Page) => page.evaluate(() => (window as unknown as { __kandinsky: { editor(): { text: string } | null } }).__kandinsky.editor()?.text ?? "");

async function note(page: Page, bar: boolean, name = "hubbard.md") {
  await page.route("**/api/config", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch(), body = await res.json();
    body.config.editor.format_bar = bar;
    await route.fulfill({ response: res, json: body });
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, name);
  await page.locator(".cm-content").click();
  await page.keyboard.press("Escape");
}

test("the formatting bar is off unless asked for", async ({ page }) => {
  await note(page, false);
  await expect(page.getByTestId("format-bar")).toHaveCount(0);
});

test("the format bar and its colour picker have one Tab stop per toolbar", async ({ page }) => {
  await note(page, true);
  const bar = page.getByTestId("format-bar");
  await expect(bar.locator('button[tabindex="0"]')).toHaveCount(1);
  const first = bar.getByRole("button", { name: "Bold" });
  await first.press("ArrowLeft");
  await expect(bar.getByRole("button", { name: "Toggle RTL / LTR direction" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(first).toBeFocused();
  const picker = bar.getByTestId("pigment-palette-btn");
  await picker.press("Enter");
  const panel = page.getByTestId("pigment-popover");
  await expect(panel.getByRole("button", { name: "Default text colour" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  const cobalt = panel.getByRole("button", { name: "Cobalt text" });
  await expect(cobalt).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: "Clear highlight" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: "Important" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(cobalt).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(picker).toBeFocused();
});

test("the formatting bar: heading, list, numbered, quote, to-do, bold, code and a table, the keys staying in the text", async ({ page, request }) => {
  await request.put("/api/file", {headers:{"x-kandinsky":"1"}, data:{path:"notes/"+practice, text:"# Formatting\n"}});
  await note(page, true, practice);
  const bar = page.getByTestId("format-bar");
  await page.keyboard.type("Gosome words"); // vim: a new last line, insert mode
  const press = (name: string) => bar.getByRole("button", { name, exact: true }).click();
  await press("Heading (again: a smaller one, then none)");
  await expect.poll(() => lastLine(page)).toBe("# some words");
  await press("Heading (again: a smaller one, then none)");
  await expect.poll(() => lastLine(page)).toBe("## some words");
  await press("List");
  await expect.poll(() => lastLine(page)).toBe("- some words");
  await press("Numbered list");
  await expect.poll(() => lastLine(page)).toBe("1. some words");
  await press("Quote");
  await expect.poll(() => lastLine(page)).toBe("> some words");
  await press("Quote");
  await expect.poll(() => lastLine(page)).toBe("some words");
  await press("To-do (again: done)");
  await expect.poll(() => lastLine(page)).toBe("- [ ] some words");
  // the keyboard is still in the text: type on, select the word, make it bold with the button
  await page.keyboard.type(" more");
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await press("Bold");
  await expect.poll(() => lastLine(page)).toBe("- [ ] some words **more**");
  await press("Code");
  await expect.poll(() => lastLine(page)).toContain("`");
  await press("Insert a table");
  await expect.poll(() => text(page)).toContain("| Column | Column |\n| --- | --- |\n|  |  |");
  // Undo the formatting and close the editor before removing its private fixture.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect.poll(() => lastLine(page)).not.toContain("[ ]");
  await page.locator(".document-group .dv-tab").filter({hasText:"format-practice"}).first().click({button:"middle"});
  await expect(bar).toBeHidden();
});
