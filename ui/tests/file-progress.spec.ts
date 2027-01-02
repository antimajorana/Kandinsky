import { expect, test, type Page } from "@playwright/test";
import { markdownWordCount, noteStatistics } from "../src/lib/editor/word-count";
import { pdfPosKey } from "../src/lib/pdf-position";
import { textPdf } from "./fixtures/pdf";
import { openFile, runCommand } from "./open";

const headers = { "x-kandinsky": "1" };
const progress = (page: Page) => page.getByRole("button", { name: "Writing progress", exact: true });
const editor = (page: Page, path: string) => page.locator(`.live-cm[data-note="${path}"]:visible`);
async function setGoal(page: Page) {
  await progress(page).click();
  const form = page.getByRole("dialog", { name: "Writing progress" });
  await form.getByRole("spinbutton").fill("8");
  await form.getByRole("button", { name: "Save goal" }).click();
  await expect(progress(page)).toHaveText("50%");
}

test("word counts use visible link labels and skip task markers, references and code", () => {
  expect(noteStatistics("---\ntype: Note\n---\n- [ ] [[list|Buy milk]]")).toMatchObject({ words: 2, minutes: 1 });
  expect(markdownWordCount("- [Read](https://example.org)")).toBe(1);
  expect(markdownWordCount("> 1. [x] **Write** l'été\n- [ ] [[folder/file|Check sources]]")).toBe(4);
  expect(markdownWordCount("Résumé déjà-vu 2026 [[trips/Paris.md]] ![[map.png]]")).toBe(4);
  expect(markdownWordCount("[Read][sources]\n\n[sources]: https://example.org \"Title\"")).toBe(1);
  expect(markdownWordCount("~~~js\nconst abc = 2\n~~~\n\n`inline code` and $a+b$")).toBe(1);
});

test("a failed rename keeps the goal and a successful rename follows the active note", async ({ page, request }) => {
  const from = "notes/progress-start.md", to = "notes/progress-finish.md";
  const note = "---\ntype: test\n---\n# Walk\n\n- [Read](https://example.org)\n\nStop here\n";
  try {
    await request.put("/api/file", { headers, data: { path: from, text: note } });
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await openFile(page, from);
    await expect(page.getByTestId("sb-words")).toContainText("4 words");
    await setGoal(page);
    const rename = async () => {
      await runCommand(page, "File: rename this file", "File: rename this file");
      const bar = page.getByTestId("palette");
      await expect(bar.getByRole("textbox")).toHaveValue("progress-start");
      await bar.getByRole("textbox").fill("progress-finish");
      await expect(bar.getByTestId("palette-item")).toHaveText(["Rename to progress-finish.md"]);
      await page.keyboard.press("Enter");
    };
    await page.route("**/api/fs/move", route => route.fulfill({ status: 409, body: "Already exists" }), { times: 1 });
    await rename();
    await expect(page.locator(".toast").filter({ hasText: "Could not rename" })).toBeVisible();
    await expect(progress(page)).toHaveText("50%");
    await editor(page, from).getByText("Stop here").click();
    await rename();
    await expect(editor(page, to).locator(".cm-activeLine")).toContainText("Stop here");
    await expect(progress(page)).toHaveText("50%");
    await page.getByTestId("nav-home").click();
    await expect(page.locator(".welcome").getByTitle(to)).toContainText("Line 8");
    await expect(page.locator(".welcome").getByTitle(from)).toHaveCount(0);
    await expect(editor(page, from)).toHaveCount(0);
    await page.reload();
    await page.getByText("Finish the GW notes.").waitFor();
    await openFile(page, to);
    await expect(progress(page)).toHaveText("50%");
    await expect(editor(page, to).locator(".cm-activeLine")).toContainText("Stop here");
    await request.put("/api/file", { headers, data: { path: from, text: "# Another note\n" } });
    await openFile(page, from);
    await expect(progress(page)).not.toContainText("%");
  } finally {
    for (const path of [from, to]) await request.post("/api/fs/trash", { headers, params: { path } });
  }
});

test("renaming a folder moves nested goals, caret and PDF positions only inside that folder", async ({ page, request }) => {
  test.setTimeout(60_000); // Includes a cold PDF engine start after the editor and tree checks.
  const from = "progress-trips", to = "progress-travel";
  const note = "plans/places.md", pdf = "books/guide.pdf";
  // Reader.where() records PDF points from the bottom. The fixture's text is at y=700
  // on a 792-point page. Leave it just below the top of the restored viewport.
  const position = { page: 2, y: 730, scale: "page-width", t: Date.now() };
  const keys = [pdfPosKey(from + "/" + pdf), pdfPosKey(to + "/" + pdf), pdfPosKey(from + "-other/" + pdf)];
  try {
    await request.put("/api/file", { headers, data: { path: from + "/" + note, text: "# Trip\n\nStart\n\nStop here\n" } });
    await request.put("/api/file", { headers, data: { path: from + "/" + pdf,
      text: textPdf([{ lines: ["Beginning"] }, { lines: ["Middle"] }, { lines: ["End"] }]) } });
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await page.evaluate(({ keys, position }) => {
      localStorage.setItem(keys[0], JSON.stringify(position));
      localStorage.setItem(keys[2], JSON.stringify({ page: 1 }));
    }, { keys, position });
    await openFile(page, from + "/" + note);
    await setGoal(page);
    await editor(page, from + "/" + note).getByText("Stop here").click();
    await page.keyboard.press("Control+w");
    await expect(page.locator(`.live-cm[data-note="${from}/${note}"]`)).toHaveCount(0);
    const folder = page.locator(`.tree-scroll .row[data-path="${from}"]`);
    await folder.focus();
    await page.keyboard.press("F2");
    const input = page.getByRole("dialog").locator("input");
    await input.fill(to);
    await input.press("Enter");
    await expect(page.locator(`.tree-scroll .row[data-path="${to}"]`)).toBeVisible();
    expect(await page.evaluate(keys => keys.map(k => JSON.parse(localStorage.getItem(k) ?? "null")), keys))
      .toEqual([null, position, { page: 1 }]);
    await openFile(page, to + "/" + note);
    await expect(editor(page, to + "/" + note).locator(".cm-activeLine")).toContainText("Stop here");
    await expect(progress(page)).toHaveText("50%");
    await request.post("/api/cmd/open", { headers, data: { args: { path: to + "/" + pdf } } });
    const pane = page.locator(".pdf-pane").last();
    await expect(pane.locator(".page-in")).toHaveValue("2", { timeout: 20000 });
    await expect(pane.locator('.page[data-page-number="2"] .textLayer').getByText("Middle")).toBeInViewport();
  } finally {
    for (const path of [from, to]) await request.post("/api/fs/trash", { headers, params: { path } });
  }
});
