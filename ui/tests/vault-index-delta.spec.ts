import { test, expect, type APIRequestContext } from "@playwright/test";
import { openFile } from "./open";

// The page's list of every file (lib/vault.ts, what links resolve against) follows file events without fetching the
// whole list again: a new file or folder is asked for alone (`/api/files?under=`), a removal drops what was under it.
const H = { "x-kandinsky": "1" };
const trash = (r: APIRequestContext, path: string) => r.post(`/api/fs/trash?path=${encodeURIComponent(path)}`, { headers: H });

test("an editor accepts input while file indexing is stalled and keeps it through retry", async ({ page, request }) => {
  const path = "notes/slow-index.md";
  await request.put("/api/file", { headers: H, data: { path, text: "# Early editing\n\nOriginal paragraph.\n\nSee [[hubbard]].\n" } });
  let release!: () => void;
  const stalled = new Promise<void>(resolve => { release = resolve; });
  let fail = true;
  await page.route("**/api/files", async route => {
    if (!fail) return route.continue();
    await stalled;
    await route.fulfill({ status: 503, json: { error: "Try again" } });
  });
  try {
    await page.goto("/?open=" + encodeURIComponent(path));
    const indicator = page.getByTestId("index-progress");
    await expect(indicator).toContainText("Indexing file links");
    const editor = page.locator(`.cm-editor[data-note="${path}"] .cm-content:visible`);
    await editor.getByText("Original paragraph.", { exact: true }).click();
    await page.keyboard.press("i");
    await page.keyboard.insertText("Early input");
    await page.keyboard.press("Escape");
    await expect(editor).toContainText("Early input");
    release();
    await expect(indicator.getByRole("button", { name: "Retry" })).toBeVisible();
    fail = false;
    await indicator.getByRole("button", { name: "Retry" }).click();
    await expect(indicator).toHaveCount(0);
    await expect(editor.locator(".cm-hmd-internal-link", {hasText:"hubbard"})).not.toHaveClass(/is-unresolved/);
    await expect(editor).toContainText("Early input");
    await expect.poll(async () => (await (await request.get("/api/file", { headers: H, params: {path} })).json()).text).toContain("Early input");
  } finally {
    release();
    await trash(request, path);
  }
});

test("a new file, a new folder and a removal reach the links without listing the whole vault again", async ({ page, request }) => {
  // a page showing the note rendered (NoteBlock → Markdown, which resolves links against the list)
  await request.put("/api/file", { headers: H, data: { path: "notes/delta-host.md", text: "# Delta host\n\nSee [[delta-new]] and [[delta-inner]].\n" } });
  await request.put("/api/file", { headers: H, data: { path: "Delta.page", text: "title: Delta\nrows:\n  - [{note: notes/delta-host.md}]\n" } });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, "Delta.page");
  const unresolved = page.locator(".internal-link.is-unresolved", { hasText: /delta-/ });
  await expect(unresolved).toHaveCount(2);

  const asked: string[] = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.pathname === "/api/files") asked.push(u.search); });
  await request.put("/api/file", { headers: H, data: { path: "notes/delta-new.md", text: "# New\n" } });
  await expect(unresolved).toHaveCount(1);
  await request.put("/api/file", { headers: H, data: { path: "notes/delta-dir/delta-inner.md", text: "# Inner\n" } });
  await expect(unresolved).toHaveCount(0);
  expect((await trash(request, "notes/delta-dir")).ok()).toBe(true);
  await expect(unresolved).toHaveCount(1);
  expect(asked.length, "asked for the new paths").toBeGreaterThan(0);
  expect(asked.every((q) => q.includes("under=")), `never the whole list: ${asked.join(" ")}`).toBe(true);

  for (const p of ["notes/delta-host.md", "notes/delta-new.md", "Delta.page"]) await trash(request, p);
});

// The editor colours a link by the same list: a note made after the link was drawn turns it from missing to found
// without the line being touched (the editor redraws on the list's change).
test("a link in the editor stops looking missing once its note is made", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: "notes/delta-editor.md", text: "# Delta editor\n\nSee [[delta-later]].\n" } });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, "delta-editor.md");
  const link = page.locator(".cm-content .cm-hmd-internal-link", { hasText: "delta-later" });
  await expect(link).toHaveClass(/is-unresolved/);
  await request.put("/api/file", { headers: H, data: { path: "notes/delta-later.md", text: "# Later\n" } });
  await expect(link).not.toHaveClass(/is-unresolved/);
  await trash(request, "notes/delta-later.md");
  await expect(link, "and missing again once it is gone").toHaveClass(/is-unresolved/);
  for (const p of ["notes/delta-editor.md"]) await trash(request, p);
});
