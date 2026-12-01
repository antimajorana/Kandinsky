import { test, expect, type Page } from "@playwright/test";
import { openFile } from "./open";

// Obsidian's keys in a note: Ctrl+B bold, Ctrl+I italic, Ctrl+K link — toggles on the selection.
// The app's own commands are on Super keys (Super+E / F1 the palette, Super+B the side panel), the
// same in a note and outside one; outside a note Ctrl+K and Ctrl+B are nobody's.
// the file's text, not what is drawn: live preview hides the marks of the span the caret has left
const lastLine = (page: Page) => page.evaluate(() => (window as unknown as { __kandinsky: { editor(): { text: string } | null } }).__kandinsky.editor()?.text.trimEnd().split("\n").pop() ?? "");
// a note of its own: the shared test vault's notes may hold what other specs typed (an unclosed `$` makes the new
// line math, where `//` is a fraction)
async function note(page: Page): Promise<void> {
  await page.request.put("/api/file", { headers: { "x-kandinsky": "1" }, data: { path: "notes/note-keys.md", text: "# Keys\n\nA line of text.\n" } });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, "note-keys.md");
  await page.locator(".cm-content").click();
  await page.keyboard.press("Escape");
  await page.keyboard.type("Go"); // vim: a new last line, insert mode
}

test("in a note Ctrl+B / Ctrl+I / Ctrl+K make bold, italic and a link, and undo them", async ({ page }) => {
  await note(page);
  await page.keyboard.press("Control+b"); // nothing selected: the pair, caret inside
  await page.keyboard.type("strong");
  await expect.poll(() => lastLine(page)).toBe("**strong**");
  await page.keyboard.press("Control+b"); // caret at the end of the bold text: the key ends it
  await page.keyboard.type(" word");
  await expect.poll(() => lastLine(page)).toBe("**strong** word");
  await page.keyboard.press("Control+Shift+ArrowLeft"); // selects "word"
  await page.keyboard.press("Control+i");
  await expect.poll(() => lastLine(page)).toBe("**strong** *word*");
  await page.keyboard.press("Control+b"); // italic and bold together
  await expect.poll(() => lastLine(page)).toBe("**strong** ***word***");
  await page.keyboard.press("Control+i"); // and each comes off by itself
  await expect.poll(() => lastLine(page)).toBe("**strong** **word**");
  await page.keyboard.press("Control+b");
  await expect.poll(() => lastLine(page)).toBe("**strong** word");
  await page.keyboard.press("Control+k"); // the selection becomes the link's text; the caret waits for the address
  await page.keyboard.type("https://example.org");
  await expect.poll(() => lastLine(page)).toBe("**strong** [word](https://example.org)");
  await expect(page.getByTestId("palette")).toHaveCount(0);
  // the app's own commands are still one key away from a note
  await page.keyboard.press("Meta+e");
  await expect(page.getByTestId("palette")).toBeVisible();
  await page.keyboard.press("Escape");
});

test("outside a note Ctrl+B does nothing and Ctrl+K is the quick switcher; the app's Super+E / Super+B open the palette and fold the sidebar", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  const home = () => page.request.get("/api/file?path=Home.md", { headers: { "x-kandinsky": "1" } }).then((r) => r.json()).then((j) => j.text as string);
  const before = await home();
  // Ctrl+B is nobody's outside a note; Ctrl+K is the quick switcher's second key (as Ctrl+O), not the note's link
  await page.keyboard.press("Control+b");
  await page.waitForTimeout(300); // a wrong binding would have acted by now
  await expect(page.getByTestId("palette")).toHaveCount(0);
  await expect(page.locator(".side-pane")).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await expect(page.getByTestId("palette")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("palette")).toHaveCount(0);
  expect(await home(), "no key reached the home note").toBe(before);
  await page.keyboard.press("Meta+e");
  await expect(page.getByTestId("palette")).toBeVisible();
  await page.keyboard.press("Escape");
  // the Notion shell's Super+B folds and unfolds its one sidebar (the classic side panel is retired)
  const toggle = page.getByTestId("sidebar-toggle");
  await expect(toggle).toHaveAttribute("aria-label", "Collapse sidebar");
  await page.keyboard.press("Meta+b");
  await expect(toggle).toHaveAttribute("aria-label", "Keep sidebar open");
  await page.keyboard.press("Meta+b");
  await expect(toggle).toHaveAttribute("aria-label", "Collapse sidebar");
});

// "tasks behave weirdly like they disappear or duplicate the - [ ]": Enter on an empty second item
// made a blank line and a new `- [ ]` (CodeMirror's loose list), and every Enter after it a blank line
test("Enter on an empty to-do ends the list; no blank line, no second marker", async ({ page }) => {
  await note(page);
  const text = () => page.evaluate(() => (window as unknown as { __kandinsky: { editor(): { text: string } | null } }).__kandinsky.editor()?.text ?? "");
  await page.keyboard.type("- [ ] buy milk");
  await page.keyboard.press("Enter");
  await expect.poll(() => lastLine(page)).toBe("- [ ]");
  await page.keyboard.press("Enter");
  await expect.poll(text).toMatch(/- \[ \] buy milk\n$/);
  await page.keyboard.type("after");
  await expect.poll(text).toMatch(/- \[ \] buy milk\nafter$/);
});

test("K05/K08: sidebar Search button shows the Search pane shortcut and opens Search from inside a note", async ({ page }) => {
  await note(page);
  const before = await page.evaluate(() => (window as unknown as { __kandinsky: { editor(): { text: string } | null } }).__kandinsky.editor()?.text ?? "");
  const searchRow = page.locator(".search-row");
  await expect(searchRow).toBeVisible();
  const kbd = (await searchRow.locator(".kbd").innerText()).trim();
  expect(kbd).not.toMatch(/^Ctrl\s*K$/i);
  expect(kbd).toMatch(/Ctrl\s*Shift\s*F/i);

  // Clicking the sidebar Search button opens the Search pane (when Search is not yet visible)
  await expect(page.getByRole("textbox", { name: "Search", exact: true })).toHaveCount(0);
  await searchRow.click();
  await expect(page.getByRole("textbox", { name: "Search", exact: true }).first()).toBeVisible();

  // Close/collapse Search by switching back to the note, then press the advertised shortcut from inside the note
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+Shift+f");
  await expect(page.getByRole("textbox", { name: "Search", exact: true }).first()).toBeVisible();
  const after = await page.evaluate(() => (window as unknown as { __kandinsky: { editor(): { text: string } | null } }).__kandinsky.editor()?.text ?? "");
  expect(after).toBe(before);
});
