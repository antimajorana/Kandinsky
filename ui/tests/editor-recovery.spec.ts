import { test, expect, type APIRequestContext, type Locator, type Page, type Request } from "@playwright/test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { WS } from "../playwright.config";
import { openFile, runCommand } from "./open";

const H = { "x-kandinsky": "1" };
const NOTE = "notes/save-recovery.md";
const RECOVERY = ".kandinsky/cache/recovery/" + NOTE;
const COPY = "notes/save-recovery (draft).md";
const COPY_2 = "notes/save-recovery (draft 2).md";
const NEW_NOTE = "notes/first-save-race.md";
const NEW_RECOVERY = ".kandinsky/cache/recovery/" + NEW_NOTE;
const CODE = "notes/slow-save.py";
const CODE_RECOVERY = ".kandinsky/cache/recovery/" + CODE;
const CODE_EXTRA = ".kandinsky/cache/recovery-copies/" + CODE + "/2.txt";
const INITIAL = "# Save recovery\n\nOriginal paragraph.\n";
const EXTERNAL = "# Save recovery\n\nThe latest disk version.\n";
const DRAFT_WORDS = "Words typed in this editor";

async function put(request: APIRequestContext, path: string, text: string) {
  expect((await request.put("/api/file", { headers: H, data: { path, text } })).ok()).toBe(true);
}

async function read(request: APIRequestContext, path: string): Promise<string | null> {
  const res = await request.get("/api/file?path=" + encodeURIComponent(path), { headers: H });
  return res.ok() ? (await res.json()).text : null;
}

async function openNote(page: Page) {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, "save-recovery.md");
  const content = page.locator('.cm-editor[data-note="notes/save-recovery.md"] .cm-content:visible');
  await expect(content).toContainText("Original paragraph.");
  return content;
}

async function editDraft(page: Page, content: Locator) {
  await content.getByText("Original paragraph.", { exact: true }).click();
  await page.keyboard.press("i");
  await page.keyboard.insertText(DRAFT_WORDS);
  await page.keyboard.press("Escape");
  await expect(content).toContainText(DRAFT_WORDS);
}

test.beforeEach(async ({ request }) => { await put(request, NOTE, INITIAL); });
test.afterEach(() => {
  for (const path of [NOTE, COPY, COPY_2, RECOVERY, NEW_NOTE, NEW_RECOVERY, CODE, CODE_RECOVERY, CODE_EXTRA]) rmSync(join(WS, path), { force: true });
});

test("the editor detects a changed file even when the file clock matches", async ({page,request}) => {
  const original = await request.get("/api/file", {headers:H, params:{path:NOTE}});
  const tag = original.headers().etag;
  expect(tag).toMatch(/^"file-[a-f0-9]{64}"$/);
  let guarded = false;
  await page.route("**/api/file", async route => {
    const req = route.request();
    if (req.method() !== "PUT" || req.postDataJSON().path !== NOTE || guarded) return route.continue();
    guarded = req.headers()["if-match"] === tag;
    const changed = await request.put("/api/file", {headers:H, data:{path:NOTE, text:EXTERNAL}});
    // Simulate the coarse clock case without relying on filesystem timing.
    await route.continue({postData: JSON.stringify({...req.postDataJSON(), base_mtime:(await changed.json()).mtime})});
  });
  const content = await openNote(page);
  await editDraft(page, content);
  await expect(page.getByTestId("editor-conflict")).toBeVisible();
  expect(guarded).toBe(true);
  await expect.poll(() => read(request, RECOVERY)).toContain(DRAFT_WORDS);
  expect(await read(request, NOTE)).toBe(EXTERNAL);
});

test("suspending the window flushes a pending edit before its autosave timer", async ({page,request}) => {
  const content = await openNote(page);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 2000));
  await editDraft(page,content);
  expect(await read(request, NOTE)).toBe(INITIAL);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {configurable:true, value:true});
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => read(request, NOTE)).toContain(DRAFT_WORDS);
});

test("an editor's first save preserves a note created after the editor opened", async ({ page, request }) => {
  let createdOutside = false;
  await page.route("**/api/file", async (route) => {
    if (route.request().method() === "PUT" && route.request().postDataJSON().path === NEW_NOTE && !createdOutside) {
      createdOutside = true;
      await put(request, NEW_NOTE, EXTERNAL);
    }
    await route.continue();
  });
  await page.goto("/?open=" + encodeURIComponent(NEW_NOTE));
  await expect(page.getByText("New file — it is created on the first save.")).toBeVisible();
  const content = page.locator(`.cm-editor[data-note="${NEW_NOTE}"] .cm-content:visible`);
  await content.click();
  await page.keyboard.press("i");
  await page.keyboard.insertText(DRAFT_WORDS);
  await page.keyboard.press("Escape");

  const conflict = page.getByTestId("editor-conflict");
  await expect(conflict).toBeVisible();
  expect(await read(request, NEW_NOTE)).toBe(EXTERNAL);
  await expect.poll(() => read(request, NEW_RECOVERY)).toBe(DRAFT_WORDS);
  await conflict.getByRole("button", { name: "Load disk version" }).click();
  await expect(content).toContainText("The latest disk version.");
  await expect(conflict).toBeHidden();
  await expect(page.getByText("New file — it is created on the first save.")).toBeHidden();
});

test("inspect an external edit and keep both versions without replacing an earlier copy", async ({ page, request }) => {
  const previous = "An earlier draft copy.";
  await put(request, COPY, previous);
  let editedOutside = false;
  await page.route("**/api/file", async (route) => {
    if (route.request().method() === "PUT" && route.request().postDataJSON().path === NOTE && !editedOutside) {
      editedOutside = true;
      await put(request, NOTE, EXTERNAL);
    }
    await route.continue();
  });
  const content = await openNote(page);
  await editDraft(page, content);
  const conflict = page.getByTestId("editor-conflict");
  await conflict.getByRole("button", { name: "Compare versions" }).click();
  const compare = page.getByTestId("draft-compare");
  await expect(compare).toContainText("Your draft");
  await expect(compare).toContainText("On disk");
  await expect(compare.locator(".side.mine")).toContainText(DRAFT_WORDS);
  await expect(compare.locator(".side.theirs")).toContainText("The latest disk version.");
  await compare.getByRole("button", { name: "Close", exact: true }).last().click();

  await conflict.getByRole("button", { name: "Keep both" }).click();
  await expect(conflict).toBeHidden();
  await expect(content).toContainText("The latest disk version.");
  expect(await read(request, NOTE)).toBe(EXTERNAL);
  expect(await read(request, COPY)).toBe(previous);
  expect(await read(request, COPY_2)).toContain(DRAFT_WORDS);
});

test("a failed save offers the draft and allows retry", async ({ page, request, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  let reject = true;
  await page.route("**/api/file", async (route) => {
    if (route.request().method() === "PUT" && route.request().postDataJSON().path === NOTE && reject) {
      await route.fulfill({ status: 503, body: "Temporary save failure" });
    } else await route.continue();
  });
  const content = await openNote(page);
  await editDraft(page, content);
  const warning = page.getByTestId("editor-save-failed");
  await expect(warning).toContainText("Draft not saved.");
  await expect.poll(() => read(request, RECOVERY)).toContain(DRAFT_WORDS);
  expect(await read(request, NOTE)).toBe(INITIAL);
  await warning.getByRole("button", { name: "Copy draft" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain(DRAFT_WORDS);
  reject = false;
  await warning.getByRole("button", { name: "Retry save" }).click();
  await expect(warning).toBeHidden();
  expect(await read(request, NOTE)).toContain(DRAFT_WORDS);
});

test("a recovered draft can be compared before restoring it", async ({ page, request }) => {
  await put(request, RECOVERY, "# Save recovery\n\nRecovered paragraph.\n");
  const content = await openNote(page);
  const recovery = page.getByTestId("editor-recovered");
  await recovery.getByRole("button", { name: "Compare recovered draft" }).click();
  const compare = page.getByTestId("draft-compare");
  await expect(compare.locator(".side.mine")).toContainText("Original paragraph.");
  await expect(compare.locator(".side.theirs")).toContainText("Recovered paragraph.");
  await compare.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(content).toContainText("Original paragraph.");
  await recovery.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(content).toContainText("Recovered paragraph.");
  await expect.poll(() => read(request, NOTE)).toContain("Recovered paragraph.");
});

test("two windows retain independent drafts and saving one leaves the other recoverable", async ({page, request, context}) => {
  test.setTimeout(60_000);
  await put(request, CODE, "a = 1\n");
  const second = await context.newPage();
  const openCode = async (target: Page) => {
    await target.goto("/?open=" + encodeURIComponent(CODE));
    const body = target.locator(".cm-content:visible").filter({hasText:"a = 1"});
    await expect(body).toBeVisible();
    return body;
  };
  const edit = async (target: Page, body: Locator, text: string) => {
    await body.getByText("a = 1", {exact:true}).click();
    await target.keyboard.press("A");
    await target.keyboard.insertText(text);
    await target.keyboard.press("Escape");
  };
  const firstText = "a = 1  # first window\n", secondText = "a = 1  # second window\n";
  try {
    const firstBody = await openCode(page), secondBody = await openCode(second);
    await edit(page, firstBody, "  # first window");
    await expect.poll(() => read(request, CODE_RECOVERY)).toBe(firstText);
    await edit(second, secondBody, "  # second window");
    await expect.poll(() => read(request, CODE_EXTRA)).toBe(secondText);
    expect(await read(request, CODE_RECOVERY)).toBe(firstText);
    await runCommand(second, "Recovery Center", "Recovery Center");
    const dialog = second.getByRole("dialog", {name:"Recovery Center"});
    const rows = dialog.locator(".entry").filter({hasText:CODE});
    await expect(rows).toHaveCount(2);
    await rows.filter({hasText:"Draft 2"}).getByRole("button",{name:"Review"}).click();
    await expect(dialog.getByLabel("Draft preview")).toHaveValue(secondText);
    await second.close();
    await firstBody.click();
    await page.keyboard.press("Control+s");
    await expect.poll(() => read(request, CODE)).toBe(firstText);
    await expect.poll(() => read(request, CODE_RECOVERY)).toBe("");
    expect(await read(request, CODE_EXTRA)).toBe(secondText);
    const body = await openCode(page);
    await page.getByTestId("editor-recovered").getByRole("button", {name:"Restore",exact:true}).click();
    await expect(body).toContainText("second window");
    await body.click();
    await page.keyboard.press("Control+s");
    await expect.poll(() => read(request,CODE)).toBe(secondText);
    await expect.poll(() => read(request,CODE_EXTRA)).toBe("");
  } finally { if (!second.isClosed()) await second.close(); await page.close(); }
});

test("a stale recovery banner cannot discard or restore a newer checkpoint", async ({page,request}) => {
  await put(request, RECOVERY, "Old checkpoint");
  const body = await openNote(page), banner = page.getByTestId("editor-recovered");
  await expect(banner).toBeVisible();
  await put(request, RECOVERY, "Second checkpoint");
  await banner.getByRole("button", {name:"Discard them"}).click();
  await expect(page.getByText("This draft changed").first()).toBeVisible();
  expect(await read(request,RECOVERY)).toBe("Second checkpoint");
  await banner.getByRole("button", {name:"Compare recovered draft"}).click();
  const compare = page.getByTestId("draft-compare");
  await expect(compare.locator(".side.theirs")).toContainText("Second checkpoint");
  await compare.getByRole("button", { name: "Close", exact:true }).last().click();
  await put(request,RECOVERY,"Third checkpoint");
  await banner.getByRole("button",{name:"Restore",exact:true}).click();
  await banner.getByRole("button",{name:"Compare recovered draft"}).click();
  await expect(compare.locator(".side.theirs")).toContainText("Third checkpoint");
  await expect(body).toContainText("Original paragraph.");
  expect(await read(request,NOTE)).toBe(INITIAL);
  expect(await read(request,RECOVERY)).toBe("Third checkpoint");
});

test("a restored note's pending save cannot clear another writer's checkpoint", async ({page,request}) => {
  await put(request,RECOVERY,"Restored checkpoint");
  await page.route("**/api/file", async route => {
    const req = route.request();
    if (req.method() === "PUT" && req.postDataJSON().path === NOTE) await put(request,RECOVERY,"Later checkpoint");
    await route.continue();
  });
  await openNote(page);
  const clear = page.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/api/file") &&
    r.request().postDataJSON().path === RECOVERY && !r.request().postDataJSON().text);
  await page.getByTestId("editor-recovered").getByRole("button",{name:"Restore",exact:true}).click();
  expect((await clear).status()).toBe(409);
  expect(await read(request,NOTE)).toBe("Restored checkpoint");
  expect(await read(request,RECOVERY)).toBe("Later checkpoint");
});

test("closing during a code save preserves edits typed after that save", async ({ page, request }) => {
  await put(request, CODE, "a = 1\n");
  let releaseSave = () => {};
  const holdSave = new Promise<void>((resolve) => { releaseSave = resolve; });
  await page.route("**/api/file", async (route) => {
    if (route.request().method() === "PUT" && route.request().postDataJSON().path === CODE) await holdSave;
    await route.continue();
  });
  const writes = (path: string) => (req: Request) =>
    req.url().endsWith("/api/file") && req.method() === "PUT" && req.postDataJSON().path === path;

  try {
    await page.goto("/?open=" + encodeURIComponent(CODE));
    const content = page.locator(".cm-content:visible").filter({ hasText: "a = 1" });
    await content.getByText("a = 1", { exact: true }).click();
    await page.keyboard.press("A");
    await page.keyboard.insertText("  # saved");
    const saving = page.waitForRequest(writes(CODE));
    await page.keyboard.press("Control+s");
    await saving;
    await page.keyboard.insertText(" plus a newer draft");
    await page.keyboard.press("Escape");
    await runCommand(page, "close tab", "Close tab");
    await expect(content).toBeHidden();
    await expect.poll(() => read(request, CODE_RECOVERY)).toBe("a = 1  # saved plus a newer draft\n");

    // Closing also writes a checkpoint. Its response can arrive while the
    // real save is still held, so wait for that file's own response as well.
    const saved = page.waitForResponse(response => writes(CODE)(response.request()));
    const recoveryFinished = page.waitForResponse((response) => writes(CODE_RECOVERY)(response.request()) && response.ok());
    releaseSave();
    expect((await saved).ok()).toBe(true);
    await recoveryFinished;
    expect(await read(request, CODE)).toBe("a = 1  # saved\n");
    expect(await read(request, CODE_RECOVERY)).toBe("a = 1  # saved plus a newer draft\n");

    await openFile(page, "slow-save.py");
    await page.getByTestId("editor-recovered").getByRole("button", { name: "Restore", exact: true }).click();
    await expect(content).toContainText("plus a newer draft");
  } finally { releaseSave(); }
});

test("version restore rechecks the note after preview and requires a fresh comparison", async ({page,request}) => {
  const label = "A deliberate checkpoint";
  const snap = await request.post("/api/history/snapshot", {headers:H, data:{path:NOTE,label}});
  expect(snap.ok()).toBe(true);
  await openNote(page);
  await runCommand(page,"version history","Version history");
  const modal = page.getByTestId("page-history-modal");
  await modal.getByTestId("history-entry-row").filter({hasText:label}).first().click();
  const restore = modal.getByTestId("history-restore-btn");
  await expect(restore).toBeEnabled();
  await put(request,NOTE,EXTERNAL);
  await restore.click();
  await expect(modal.getByRole("alert")).toContainText("The note or snapshot changed");
  expect(await read(request,NOTE)).toBe(EXTERNAL);
  await expect(restore).toBeDisabled();
  await modal.getByRole("button",{name:"Refresh comparison"}).click();
  await expect(restore).toBeEnabled();
  await restore.click();
  await expect(modal).toBeHidden();
  expect(await read(request,NOTE)).toBe(INITIAL);
});
test("a stalled save has a recovery copy before it finishes and clears it on success", async ({page,request}) => {
  let resume!: () => void;
  const paused = new Promise<void>(resolve => { resume = resolve; });
  let attempted = false;
  await page.route("**/api/file", async route => {
    const req = route.request();
    if (req.method() === "PUT" && req.postDataJSON().path === NOTE) {
      attempted = true;
      await paused;
    }
    await route.continue();
  });
  const content = await openNote(page);
  try {
    await editDraft(page, content);
    await expect.poll(() => read(request, RECOVERY), {timeout: 10000}).toContain(DRAFT_WORDS);
    expect(attempted).toBe(true);
    expect(await read(request, NOTE)).toBe(INITIAL);
  } finally { resume(); }
  await expect.poll(() => read(request, NOTE)).toContain(DRAFT_WORDS);
  await expect.poll(() => read(request, RECOVERY)).toBe("");
  await runCommand(page, "Recovery Center", "Recovery Center");
  const dialog = page.getByRole("dialog", {name:"Recovery Center"});
  await expect(dialog.getByRole("heading", {name:"Unsaved drafts"})).toBeVisible();
  await expect(dialog.locator(".entry").filter({hasText: NOTE}).getByRole("button", {name:"Review"})).toHaveCount(0);
});

test("after a renderer crash a fresh window can restore the checkpoint of a stalled save", async ({page, browser, browserName, baseURL, request}) => {
  test.skip(browserName !== "chromium", "Crash only the disposable Chromium renderer via CDP");
  test.setTimeout(60_000);
  const context = await browser.newContext({baseURL, storageState: await page.context().storageState()});
  const draft = await context.newPage();
  let writing = false;
  try {
    // Keep the main write in the renderer. There is deliberately no unload
    // handler, normal close or successful save to rescue the text.
    await draft.route("**/api/file", async route => {
      const req = route.request();
      if (req.method() === "PUT" && req.postDataJSON().path === NOTE) {
        writing = true;
        return;
      }
      await route.continue();
    });
    await editDraft(draft, await openNote(draft));
    await expect.poll(() => read(request, RECOVERY), {timeout: 10000}).toContain(DRAFT_WORDS);
    expect(writing).toBe(true);
    const cdp = await context.newCDPSession(draft);
    const crashed = draft.waitForEvent("crash");
    void cdp.send("Page.crash").catch(() => {});
    await crashed;
  } finally { await context.close(); }
  expect(await read(request, NOTE)).toBe(INITIAL);
  const content = await openNote(page);
  await page.getByTestId("editor-recovered").getByRole("button", {name: "Restore", exact:true}).click();
  await expect(content).toContainText(DRAFT_WORDS);
  await expect.poll(() => read(request, NOTE)).toContain(DRAFT_WORDS);
});

test("continuous typing checkpoints before the save debounce can fire", async ({page, request}) => {
  const content = await openNote(page);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 2000));
  await content.getByText("Original paragraph.", {exact:true}).click();
  await page.keyboard.press("i");
  for (const word of ["One ", "long ", "line ", "of ", "typing "]) {
    await page.keyboard.insertText(word);
    await page.clock.fastForward(405);
  }
  await expect.poll(() => read(request, RECOVERY)).toContain("One long line of typing");
  expect(await read(request, NOTE)).toBe(INITIAL);
  await page.clock.fastForward(700);
  await expect.poll(() => read(request, NOTE)).toContain("One long line of typing");
  await expect.poll(() => read(request, RECOVERY)).toBe("");
});
test("closing behind two slow saves keeps the latest draft until the second write succeeds", async ({page,request}) => {
  let first!: () => void, second!: () => void;
  const waits = [new Promise<void>(resolve => { first = resolve; }), new Promise<void>(resolve => { second = resolve; })];
  let attempts = 0;
  let clearedEarly = false;
  await page.route("**/api/file", async route => {
    const req = route.request();
    if (req.method() === "PUT") {
      const {path,text} = req.postDataJSON();
      if (path === NOTE) await waits[attempts++];
      if (path === RECOVERY && !text) clearedEarly = true;
    }
    await route.continue();
  });
  const content = await openNote(page);
  try {
    await editDraft(page, content);
    await expect.poll(() => attempts).toBe(1);
    await page.keyboard.press("A");
    await page.keyboard.insertText(" latest addition");
    await page.keyboard.press("Escape");
    await runCommand(page, "close tab", "Close tab");
    await expect(content).toBeHidden();
    await expect.poll(() => read(request, RECOVERY)).toContain("latest addition");
    first();
    await expect.poll(() => attempts).toBe(2);
    expect(await read(request, NOTE)).toContain(DRAFT_WORDS);
    expect(await read(request, RECOVERY)).toContain("latest addition");
    expect(clearedEarly).toBe(false);
  } finally { first(); second(); }
  await expect.poll(() => read(request, NOTE)).toContain("latest addition");
  await expect.poll(() => read(request, RECOVERY)).toBe("");
});
