import { test, expect } from "@playwright/test";
import { openFile } from "./open";

test("a Base row can be dragged over a tab to link the note without moving its source", async ({page, request}) => {
  const headers = {"x-kandinsky":"1"};
  const dir = "drop-link-fixture";
  const source = dir + "/Source.md", destination = dir + "/Write.md";
  const put = async (path:string, text:string) => {
    expect((await request.put("/api/file", {headers, data:{path, text}})).ok()).toBe(true);
  };
  const read = async (path:string) => (await (await request.get("/api/file", {headers, params:{path}})).json()).text;
  try {
    await put(source, "Do not move this note.");
    await put(destination, "Writing here.");
    await put(dir + "/Links.base", 'filters: \'file.inFolder("drop-link-fixture")\'\nviews: [{type: table, name: Notes, order: [file.name]}]\n');
    await page.goto("/");
    await openFile(page, destination);
    await openFile(page, dir + "/Links.base");
    const name = page.locator(".base-pane td.first .name").filter({hasText:"Source"}).first();
    const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
    await name.dispatchEvent("dragstart", {dataTransfer});
    expect(await dataTransfer.evaluate(d => d.getData("application/x-kandinsky-path"))).toBe(source);
    await page.locator(".kandinsky-tab").filter({hasText:"Write"}).first().dispatchEvent("dragover", {dataTransfer});
    const line = page.locator('.cm-editor[data-note="drop-link-fixture/Write.md"] .cm-line:visible').first();
    await expect(line).toBeVisible();
    const box = (await line.boundingBox())!;
    await line.dispatchEvent("drop", {dataTransfer, clientX:box.x + 1, clientY:box.y + 5});
    await expect.poll(() => read(destination)).toContain("[[drop-link-fixture/Source]]");
    expect(await read(source)).toBe("Do not move this note.");
  } finally { await request.post("/api/fs/trash", {headers,params:{path:dir}}); }
});

// A vault row dragged out of the app is a file to the desktop: `text/uri-list` (file://, the vault being on this
// computer) for Linux file managers, `DownloadURL` for Chromium (WebView2 on Windows); inside the app, the path.
test("a file row dragged from the tree carries the path, a file:// URI and a download URL", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.keyboard.press("Meta+Shift+f"); // the Files pane
  await page.locator('.row.is-dir[data-path="notes"]').first().click(); // opened
  const row = page.locator('.row[data-path="notes/hubbard.md"]').first();
  await row.waitFor();
  const got = await row.evaluate((el) => {
    const dt = new DataTransfer();
    el.dispatchEvent(new DragEvent("dragstart", { dataTransfer: dt, bubbles: true, cancelable: true }));
    return { path: dt.getData("application/x-kandinsky-path"), text: dt.getData("text/plain"), uri: dt.getData("text/uri-list"), dl: dt.getData("DownloadURL") };
  });
  expect(got.path).toBe("notes/hubbard.md");
  expect(got.text).toBe("notes/hubbard.md");
  expect(got.uri).toMatch(/^file:\/\/\/.+\/notes\/hubbard\.md$/);
  expect(got.dl).toMatch(/^application\/octet-stream:hubbard\.md:http:\/\/127\.0\.0\.1:\d+\/api\/raw\?path=notes%2Fhubbard\.md$/);
  // the file:// URI names the real file: the server serves the same bytes under /api/raw
  const raw = await (await page.request.get(got.dl.split(":").slice(2).join(":"))).text();
  expect(raw.length).toBeGreaterThan(0);
});

test("a folder row dragged out carries its file:// URI but no download", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.keyboard.press("Meta+Shift+f");
  const row = page.locator('.row.is-dir[data-path="notes"]').first();
  await row.waitFor();
  const got = await row.evaluate((el) => {
    const dt = new DataTransfer();
    el.dispatchEvent(new DragEvent("dragstart", { dataTransfer: dt, bubbles: true, cancelable: true }));
    return { uri: dt.getData("text/uri-list"), dl: dt.getData("DownloadURL") };
  });
  expect(got.uri).toMatch(/^file:\/\/\/.+\/notes$/);
  expect(got.dl).toBe("");
});
