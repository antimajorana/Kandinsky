import { test, expect, type Page } from "@playwright/test";
import { openFile } from "./open";

// A file opens at the caret and scroll it was left at, not at its top (lib/editor/places.ts).
const H = { "x-kandinsky": "1" };

async function open(page: Page, name: string) {
  await openFile(page, `${name}.md`);
  await expect(page.locator(".dv-active-group .cm-editor.cm-focused")).toBeVisible();
}

// On Home the editor probe still reports the last editor, even while detached.
const editor = (page: Page) => page.evaluate(() => (window as unknown as {
  __kandinsky: { editor(): { text: string; ranges: {from: number; to: number}[] } | null }
}).__kandinsky.editor());

test("a note opens where it was left", async ({ page, request }) => {
  const text = "# Long\n\n" + Array.from({ length: 300 }, (_, i) => `line ${i + 1}`).join("\n\n") + "\n";
  await request.put("/api/file", { headers: H, data: { path: "notes/long-place.md", text } });
  await page.goto("/");
  await open(page, "long-place");
  await page.keyboard.press("Control+End"); // the empty line after the last
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(".cm-activeLine")).toContainText("line 300");
  await page.keyboard.press("Control+w");
  await expect(page.locator(".dv-tab", { hasText: "long-place" })).toHaveCount(0);
  await open(page, "long-place");
  await expect(page.locator(".cm-activeLine")).toContainText("line 300");
  await expect(page.locator(".cm-line", { hasText: /^line 300$/ })).toBeInViewport();
});

test("reopening an unchanged note keeps the selection but a replaced note only keeps the caret", async ({ page, request }) => {
  const path = "notes/selected-place.md";
  const before = (await (await request.get("/api/config", {headers: H})).json()).config;
  const write = async (text: string) => {
    expect((await request.put("/api/file", {headers: H, data: {path, text}})).ok()).toBeTruthy();
  };
  const ranges = async () => (await editor(page))?.ranges;
  const close = async () => {
    await page.keyboard.press("Control+w");
    await expect(page.locator('.cm-editor[data-note="notes/selected-place.md"]')).toHaveCount(0);
  };
  try {
    await request.put("/api/config", {headers: H, data: {...before, vim:false}});
    await write("Keep this passage");
    await page.goto("/");
    await open(page, "selected-place");
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Shift+Home");
    await expect.poll(ranges).toEqual([{from:0,to:17}]);
    await close();
    await open(page, "selected-place");
    await expect.poll(ranges).toEqual([{from:0,to:17}]);
    await close();
    await write("Changed elsewhere");
    await open(page, "selected-place");
    await expect.poll(ranges).toEqual([{from:0,to:0}]);
  } finally {
    await request.put("/api/config", {headers:H, data:before});
  }
});

test("closing a hidden note after an external edit never selects the replacement text", async ({ page, request }) => {
  const path = "notes/hidden-place.md";
  const before = (await (await request.get("/api/config", {headers: H})).json()).config;
  const write = async (text: string) => {
    expect((await request.put("/api/file", {headers: H, data: {path, text}})).ok()).toBe(true);
  };
  try {
    await request.put("/api/config", {headers: H, data: {...before, vim:false}});
    await write("Keep this passage");
    await page.goto("/");
    await open(page, "hidden-place");
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Shift+Home");
    await expect.poll(() => editor(page)).toMatchObject({ranges: [{from: 0, to: 17}]});
    await page.getByTestId("nav-home").click();
    await expect(page.locator(`.cm-editor[data-note="${path}"]`)).toHaveCount(0);
    await write("Changed elsewhere");
    await expect.poll(() => editor(page)).toMatchObject({text: "Changed elsewhere"});
    const tab = page.locator(`.kandinsky-tab[title="${path}"]`);
    await tab.click({button: "middle"});
    await expect(tab).toHaveCount(0);
    await open(page, "hidden-place");
    await expect.poll(() => editor(page)).toMatchObject({text: "Changed elsewhere", ranges: [{from: 0, to: 0}]});
  } finally {
    await request.put("/api/config", {headers: H, data: before});
    await request.post("/api/fs/trash", {headers: H, params: {path}});
  }
});
