import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { WS } from "../playwright.config";

// A note can be deleted from its tab: the tab's menu moves it to the Trash.
const H = { "x-kandinsky": "1" };
const VAULT_TRASH = /^\.kandinsky\/trash\/\d{8}-\d{6}(?:-\d+)?$/;
const put = async (request: APIRequestContext, path: string, text: string) => {
  expect((await request.put("/api/file", { headers: H, data: { path, text } })).ok()).toBe(true);
};
const read = async (request: APIRequestContext, path: string) => {
  const res = await request.get("/api/file", { headers: H, params: { path } });
  return res.ok() ? (await res.json()).text as string : null;
};

async function trashFromEditor(page: Page, path: string): Promise<string> {
  await page.goto("/?open=" + encodeURIComponent(path));
  await expect(page.locator(`.cm-editor[data-note="${path}"]`)).toBeVisible();
  const moved = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/api/fs/trash" && url.searchParams.get("path") === path;
  });
  await page.getByTestId("editor-more-btn").click();
  await page.getByRole("menuitem", { name: "Move to Trash", exact: true }).click();
  const response = await moved;
  expect(response.ok()).toBe(true);
  expect(new URL(response.url()).searchParams.get("vault")).toBe("true");
  expect(response.request().headers()["if-match"]).toMatch(/^"file-[a-f0-9]{64}"$/);
  const { to } = await response.json();
  expect(to).toMatch(VAULT_TRASH);
  return to;
}
// The tab is a row of the sidebar's Open section, which lists a lone tab only with vertical tabs.
// The config is shared by every spec of the run: it is put back after the test, whatever its outcome.
let savedConfig: unknown = null;
test.afterEach(async ({ request }) => {
  if (savedConfig) await request.put("/api/config", { headers: H, data: savedConfig });
  savedConfig = null;
});

test("a note's tab moves it to the Trash, after a yes, and closes", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: "notes/to-trash-from-tab.md", text: "# Bye\n" } });
  const cfg = (await (await request.get("/api/config", { headers: H })).json()).config;
  savedConfig = cfg;
  expect((await request.put("/api/config", { headers: H, data: { ...cfg, ui: { ...cfg.ui, tabs: "vertical" } } })).ok()).toBe(true);
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.keyboard.press("Control+p");
  await page.keyboard.type("to-trash-from-tab");
  await expect(page.getByTestId("palette").getByText(/to-trash-from-tab/).first()).toBeVisible();
  await page.keyboard.press("Enter");
  const tab = page.getByTestId("sidebar").getByTestId("open-tabs").locator(".pane-row", { hasText: "to-trash-from-tab" });
  await expect(tab).toHaveCount(1);
  await expect(page.locator('.cm-editor[data-note="notes/to-trash-from-tab.md"]')).toBeVisible();
  await tab.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to Trash…" }).click();
  const pending = page.waitForRequest(r => new URL(r.url()).pathname === "/api/fs/trash");
  await page.getByTestId("palette").getByText("Move notes/to-trash-from-tab.md to the Trash").click();
  expect((await pending).headers()["if-match"]).toMatch(/^"file-/);
  await expect(tab).toHaveCount(0);
  await expect.poll(async () => (await request.get("/api/file?path=notes/to-trash-from-tab.md", { headers: H })).status()).toBe(404);
});

test("Undo restores a trashed note to its original path and refuses a replacement", async ({ page, request }) => {
  const path = "notes/restore-from-toast.md";
  const original = "# A note to restore\n";
  const replacement = "# A new note at the old path\n";
  const buckets: string[] = [];
  try {
    await put(request, path, original);
    const trashed = await trashFromEditor(page, path);
    buckets.push(trashed);
    expect(await read(request, `${trashed}/${path}`)).toBe(original);
    const undo = page.getByRole("status").filter({ hasText: "Moved to Trash" }).getByRole("button", { name: "Undo", exact: true });
    await undo.click();
    await expect.poll(() => read(request, path)).toBe(original);
    await expect(page.locator(`.cm-editor[data-note="${path}"]`)).toBeVisible();
    expect(await read(request, `${trashed}/${path}`)).toBeNull();

    const trashedAgain = await trashFromEditor(page, path);
    buckets.push(trashedAgain);
    await put(request, path, replacement);
    await undo.click();
    await expect(page.getByRole("alert").filter({ hasText: "Could not restore" })).toContainText("The original is still in Trash.");
    expect(await read(request, path)).toBe(replacement);
    expect(await read(request, `${trashedAgain}/${path}`)).toBe(original);
  } finally {
    rmSync(join(WS, path), { recursive: true, force: true });
    for (const bucket of buckets) rmSync(join(WS, bucket, path), { force: true });
  }
});

for (const refused of [false, true]) {
  test(`edits during a pending Trash survive tab close and a ${refused ? "failed" : "successful"} response`, async ({page,request}) => {
    const path = `notes/trash-pending-${refused}.md`, recovery = ".kandinsky/cache/recovery/" + path;
    await put(request,path,"First draft");
    await page.goto("/?open=" + encodeURIComponent(path));
    const editor = page.locator(`.cm-editor[data-note="${path}"]`);
    await expect(editor).toBeVisible();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/fs/trash?**",async route => {
      await gate;
      if (refused) return route.fulfill({status:409,json:{error:"changed"}});
      return route.continue();
    }, {times:1});
    const pending = page.waitForRequest(r => new URL(r.url()).pathname === "/api/fs/trash");
    const done = page.waitForResponse(r => new URL(r.url()).pathname === "/api/fs/trash");
    try {
      await page.getByTestId("editor-more-btn").click();
      await page.getByRole("menuitem", {name:"Move to Trash",exact:true}).click();
      await pending;
      await editor.locator(".cm-content").click();
      await page.keyboard.press("Control+End");
      await page.keyboard.insertText(" and a late edit");
      await expect(editor).toContainText("and a late edit");
      await page.keyboard.press("Control+w");
      await expect(editor).toHaveCount(0);
    } finally { release(); }
    expect((await done).status()).toBe(refused ? 409 : 200);
    await expect.poll(() => read(request,recovery)).toBe("First draft and a late edit");
    expect(await read(request,path)).toBe(refused ? "First draft" : null);
  });
}

test("the editor cannot trash a revision that replaced the one on screen", async ({page,request}) => {
  const path = "notes/trash-race.md";
  await put(request,path,"First draft");
  await page.goto("/?open=" + encodeURIComponent(path));
  await expect(page.locator(`.cm-editor[data-note="${path}"]`)).toBeVisible();
  await page.route("**/api/fs/trash?**",async route => {
    await put(request,path,"Replacement");
    await route.continue();
  },{times:1});
  const response = page.waitForResponse(r => new URL(r.url()).pathname === "/api/fs/trash");
  await page.getByTestId("editor-more-btn").click();
  await page.getByRole("menuitem", {name:"Move to Trash",exact:true}).click();
  expect((await response).status()).toBe(409);
  expect(await read(request,path)).toBe("Replacement");
});

test("a failed Trash listing offers Retry and cannot masquerade as an empty vault", async ({page,request}) => {
  const path = "notes/trash-retry.md";
  await put(request,path,"Retained");
  const r = await request.post("/api/fs/trash",{headers:H,params:{path,vault:"true"}});
  const {to} = await r.json();
  expect(to).toMatch(VAULT_TRASH);
  await page.goto("/");
  await page.route(url => url.pathname === "/api/tree" && url.searchParams.get("path") === ".kandinsky/trash",
    route => route.fulfill({status:503, json:{error:"temporarily offline"}}),{times:1});
  await page.getByTestId("sidebar").getByRole("button", {name:"Trash",exact:true}).click();
  const modal = page.getByTestId("trash-modal");
  await expect(modal.getByRole("alert")).toContainText("Could not load Trash");
  await expect(modal.getByText(/Trash is empty/)).toHaveCount(0);
  await modal.getByRole("button", {name:"Retry",exact:true}).click();
  await expect(modal.getByTitle(to,{exact:true})).toBeVisible();
});

test("Trash restores a nested folder beside an existing folder of the same name", async ({ page, request }) => {
  const parent = "restore-trash-fixture";
  const name = "restore-folder.v1";
  const directory = `${parent}/${name}`;
  const note = `${directory}/record.md`;
  const original = "# Trashed folder contents\n";
  const replacement = "# Replacement folder contents\n";
  let bucket: string | undefined;
  try {
    await put(request, note, original);
    const response = await request.post("/api/fs/trash", { headers: H, params: { path: directory } });
    expect(response.ok()).toBe(true);
    const trashed: { path: string; to: string } = await response.json();
    expect(trashed).toEqual({ path: directory, to: expect.stringMatching(VAULT_TRASH) });
    const { to } = trashed;
    bucket = to;
    expect(await read(request, `${bucket}/${note}`)).toBe(original);
    await put(request, note, replacement);

    await page.goto("/");
    await page.getByTestId("sidebar").getByRole("button", { name: "Trash", exact: true }).click();
    const modal = page.getByTestId("trash-modal");
    const row = (path: string) => modal.locator(".trash-row").filter({ has: page.getByTitle(path, { exact: true }) });
    await expect(row(to).getByRole("button", { name: "Restore", exact: true })).toHaveCount(0);
    await modal.getByTitle(to, { exact: true }).click();
    await modal.getByTitle(`${bucket}/${parent}`, { exact: true }).click();
    await row(`${bucket}/${directory}`).getByRole("button", { name: "Restore", exact: true }).click();

    await expect.poll(() => read(request, `${directory} (restored)/record.md`)).toBe(original);
    expect(await read(request, note)).toBe(replacement);
    expect(await read(request, `${bucket}/${note}`)).toBeNull();
  } finally {
    for (const path of [parent, name]) rmSync(join(WS, path), { recursive: true, force: true });
    if (bucket) rmSync(join(WS, bucket, parent), { recursive: true, force: true });
  }
});
