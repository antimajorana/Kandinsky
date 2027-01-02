import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

// The explorer's tools beyond browsing: Quick look (Space: the file large over the list, ← → through the folder's
// files, Esc back to the list) and Move to… (a folder of the vault chosen in the palette).
const H = { "x-kandinsky": "1" };
const put = (r: APIRequestContext, path: string, text = `# ${path}\n`) => r.put("/api/file", { headers: H, data: { path, text } });
const xrow = (page: Page, name: string) => page.locator(".explorer .x-row", { has: page.locator(".label", { hasText: new RegExp(`^${name.replace(/[.[\]]/g, "\\$&")}$`) }) });

async function explorerAt(page: Page, note: string, folder: string) {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.evaluate((p) => (window as any).__kandinsky.open(p), note);
  await page.locator(".editor-pane:visible").getByRole("button", { name: `Show ${folder} in the explorer`, exact: true }).click();
  await expect(page.locator(".explorer .crumbs")).toContainText(folder);
}

test("Quick look: Space shows the file over the list, → the next one, Esc back to the list", async ({ page, request }) => {
  await put(request, "ql/a.md", "# Alpha\n\nfirst file\n");
  await put(request, "ql/b.md", "# Beta\n\nsecond file\n");
  await explorerAt(page, "ql/a.md", "ql");
  await xrow(page, "a.md").click();
  await page.keyboard.press(" ");
  const look = page.getByRole("dialog", { name: /Quick look/ });
  await expect(look).toBeVisible();
  await expect(look.locator(".ql-meta")).toContainText("1 of 2");
  await page.keyboard.press("ArrowRight");
  await expect(look).toHaveAttribute("aria-label", "Quick look: b.md");
  await page.keyboard.press("Escape");
  await expect(look).toHaveCount(0);
  await expect(page.locator(".explorer .x-row.sel")).toContainText("b.md"); // the list follows the look
});

test("Move to…: a row's menu moves it into a folder chosen in the palette", async ({ page, request }) => {
  await put(request, "mv-from/note.md", "# Note\n");
  await put(request, "mv-to/keep.md", "# Keep\n");
  await explorerAt(page, "mv-from/note.md", "mv-from");
  await xrow(page, "note.md").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to… a folder of the vault" }).click();
  const palette = page.getByTestId("palette");
  await page.keyboard.type("mv-to");
  await palette.getByText("mv-to", { exact: true }).first().click();
  await expect.poll(async () => (await request.get("/api/file?path=mv-to/note.md", { headers: H })).status()).toBe(200);
  await expect(xrow(page, "note.md")).toHaveCount(0);
});

test("a folder’s README opens above its files", async ({ page, request }) => {
  await put(request, "rd/README.md", "# About this folder\n\nThe runs of November.\n");
  await put(request, "rd/run.md", "# A run\n");
  await explorerAt(page, "rd/run.md", "rd");
  const readme = page.locator(".explorer .x-readme");
  await expect(readme.getByText("The runs of November.")).toBeHidden();
  await readme.locator("summary").click();
  await expect(readme.getByText("The runs of November.")).toBeVisible();
});

test("Shift extends and shrinks a selection, Delete only targets selected files", async ({ page, request }) => {
  const folder = "pick-range";
  for (const name of ["a.md", "b.md", "c.md"]) await put(request, folder + "/" + name);
  await explorerAt(page, folder + "/a.md", folder);
  const selected = page.locator('.explorer .x-row[aria-selected="true"]');
  await xrow(page, "a.md").click();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(selected).toHaveCount(3);
  await page.keyboard.press("Shift+ArrowUp");
  await expect(selected).toHaveCount(2);
  await page.keyboard.press("Delete");
  const confirm = page.getByRole("alertdialog");
  await confirm.getByText("Review selection").click();
  await expect(confirm.getByRole("listitem")).toHaveText(["a.md", "b.md"]);
  await confirm.getByText("Cancel").click();
  await xrow(page, "b.md").click({ modifiers: ["Control"] });
  await expect(selected).toHaveAttribute("data-name", "a.md");
  await page.keyboard.press("Delete");
  await expect(confirm).toContainText("“a.md”");
  await confirm.getByText("Cancel").click();
  await xrow(page, "a.md").click({ modifiers: ["Control"] });
  await expect(selected).toHaveCount(0);
  await page.keyboard.press("Delete");
  await expect(confirm).toHaveCount(0);
});

test("several rows picked with Ctrl move together through one Move to…", async ({ page, request }) => {
  await put(request, "pk/a.md", "# A\n");
  await put(request, "pk/b.md", "# B\n");
  await put(request, "pk/c.md", "# C\n");
  await put(request, "pk-to/keep.md", "# Keep\n");
  await explorerAt(page, "pk/a.md", "pk");
  await xrow(page, "a.md").click();
  await xrow(page, "b.md").click({ modifiers: ["Control"] });
  await expect(page.locator(".explorer .x-row.picked")).toHaveCount(2);
  await xrow(page, "b.md").click({ button: "right" });
  await page.getByRole("menuitem", { name: /Move 2 items to…/ }).click();
  await page.keyboard.type("pk-to");
  await page.getByTestId("palette").getByText("pk-to", { exact: true }).first().click();
  const plan = page.getByRole("region", {name: "Batch move"});
  await expect(plan.getByLabel("Move preview")).toContainText("pk/a.md → pk-to/a.md");
  await expect(plan.getByLabel("Move preview")).toContainText("pk/b.md → pk-to/b.md");
  expect((await request.get("/api/file?path=pk/a.md", {headers:H})).status()).toBe(200);
  await plan.getByRole("button", {name: "Move items"}).click();
  for (const f of ["a.md", "b.md"]) await expect.poll(async () => (await request.get(`/api/file?path=pk-to/${f}`, { headers: H })).status()).toBe(200);
  expect((await request.get("/api/file?path=pk/c.md", { headers: H })).status()).toBe(200); // not picked: stays
});


test("a late destination collision leaves the entire selection unmoved", async ({page,request}) => {
  const from = "late-from", to = "late-to";
  await put(request, from + "/first.md", "one");
  await put(request, from + "/second.md", "two");
  await put(request, to + "/stay.md");
  await explorerAt(page, from + "/first.md", from);
  await xrow(page,"first.md").click();
  await xrow(page,"second.md").click({modifiers:["Control"]});
  await xrow(page,"second.md").click({button:"right"});
  await page.getByRole("menuitem", {name: /Move 2 items to…/}).click();
  await page.keyboard.type(to);
  await page.getByTestId("palette").getByText(to, {exact:true}).first().click();
  const plan = page.getByRole("region", {name:"Batch move"});
  const apply = plan.getByRole("button", {name:"Move items"});
  await expect(apply).toBeEnabled();
  await put(request, to + "/second.md", "replacement");
  await apply.click();
  await expect(plan.getByRole("alert")).toContainText("already exists");
  await expect(apply).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(plan).toHaveCount(0);
  const read = async (path:string) => (await (await request.get("/api/file", {headers:H,params:{path}})).json()).text;
  expect(await read(from + "/first.md")).toBe("one");
  expect(await read(from + "/second.md")).toBe("two");
  expect(await read(to + "/second.md")).toBe("replacement");
});

test("one Undo restores a selection from Trash while leaving a replacement alone", async ({page,request}) => {
  const folder = "trash-batch";
  await put(request, folder + "/keep.md");
  await put(request, folder + "/a.md", "one");
  await put(request, folder + "/b.md", "two");
  await explorerAt(page, folder + "/keep.md", folder);
  await xrow(page,"a.md").click();
  await xrow(page,"b.md").click({modifiers:["Control"]});
  await xrow(page,"b.md").click({button:"right"});
  await page.getByRole("menuitem", {name:"Move 2 items to Trash…"}).click();
  await page.getByRole("alertdialog").getByRole("button", {name:"Move to Trash"}).click();
  const undo = page.getByRole("status").filter({hasText:"2 items · Vault Trash"}).getByRole("button", {name:"Undo",exact:true});
  await expect(undo).toBeVisible();
  await put(request, folder + "/b.md", "replacement");
  await undo.click();
  await expect(page.getByRole("alert").filter({hasText:"Could not restore 1 of 2"})).toContainText("The original is still in Trash.");
  const read = async (path:string) => (await (await request.get("/api/file", {headers:H,params:{path}})).json()).text;
  expect(await read(folder + "/a.md")).toBe("one");
  expect(await read(folder + "/b.md")).toBe("replacement");
});

test("the folder menu remains usable while a background listing is in flight", async ({ page, request }) => {
  await put(request, "menu-refresh/note.md");
  await explorerAt(page, "menu-refresh/note.md", "menu-refresh");
  await expect(xrow(page, "note.md")).toBeVisible();
  const trigger = page.locator(".explorer").getByRole("button", {name:"Folder actions"});
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const listing = (url:string) => {
    const u = new URL(url);
    return u.pathname === "/api/tree" && u.searchParams.get("path") === "menu-refresh";
  };
  await page.route("**/api/tree?**", async route => {
    if (listing(route.request().url())) await held;
    await route.continue();
  });
  try {
    await trigger.click();
    const refreshing = page.waitForRequest(req => listing(req.url()));
    await page.getByRole("menuitem", {name:"Refresh"}).click();
    await refreshing;
    await expect(trigger).toBeEnabled();
    await trigger.click();
    await expect(page.getByRole("menuitem", {name:"Undo file move"})).toBeVisible();
  } finally { release(); }
});

test("batch rename previews conflicts and supports undo and redo", async ({ page, request }) => {
  await put(request, "batch/a.md");
  await put(request, "batch/b.md");
  await put(request, "batch/x-a.md");
  await explorerAt(page, "batch/a.md", "batch");
  await xrow(page, "a.md").click();
  await xrow(page, "b.md").click({ modifiers: ["Control"] });
  await xrow(page, "b.md").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename 2 items…" }).click();
  const batch = page.getByRole("region", { name: "Batch rename" });
  await batch.getByLabel("Prefix").fill("x-");
  await expect(batch.getByRole("alert")).toContainText("already exists");
  await expect(batch.getByRole("button", { name: "Rename items" })).toBeDisabled();
  await batch.getByLabel("Prefix").fill("new-");
  await expect(batch.getByLabel("Rename preview")).toContainText("batch/a.md → batch/new-a.md");
  await expect(batch.getByRole("button", { name: "Rename items" })).toBeEnabled();
  await batch.getByRole("button", { name: "Rename items" }).click();
  const status = page.locator(".explorer .status");
  await expect(status).toContainText("Renamed 2 items.");
  await expect(xrow(page, "new-a.md")).toBeVisible();
  await expect(xrow(page, "new-b.md")).toBeVisible();
  const folderActions = page.locator(".explorer").getByRole("button", { name: "Folder actions" });
  await expect(folderActions).toBeEnabled();
  await folderActions.click();
  await page.getByRole("menuitem", { name: "Undo file move" }).click();
  await expect(status).toContainText("Undid 2 move(s).");
  await expect(xrow(page, "a.md")).toBeVisible();
  await expect(xrow(page, "b.md")).toBeVisible();
  await expect(folderActions).toBeEnabled();
  await folderActions.click();
  await page.getByRole("menuitem", { name: "Redo file move" }).click();
  await expect(status).toContainText("Redid 2 move(s).");
  await expect(xrow(page, "new-a.md")).toBeVisible();
  await expect(xrow(page, "new-b.md")).toBeVisible();
});


test("undo skips a changed file and keeps the remaining move undoable", async ({ page, request }) => {
  await put(request, "hist/a.md", "# A\n");
  await put(request, "hist/b.md", "# B\n");
  await explorerAt(page, "hist/a.md", "hist");
  await xrow(page, "a.md").click();
  await xrow(page, "b.md").click({ modifiers: ["Control"] });
  await xrow(page, "b.md").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename 2 items…" }).click();
  const batch = page.getByRole("region", { name: "Batch rename" });
  await batch.getByLabel("Prefix").fill("new-");
  await expect(batch.getByRole("button", { name: "Rename items" })).toBeEnabled();
  await batch.getByRole("button", { name: "Rename items" }).click();
  const status = page.locator(".explorer .status");
  await expect(status).toContainText("Renamed 2 items.");
  await expect(xrow(page, "new-a.md")).toBeVisible();
  await put(request, "hist/new-a.md", "# Changed after rename\n");
  const folderActions = page.locator(".explorer").getByRole("button", { name: "Folder actions" });
  await expect(folderActions).toBeEnabled();
  await folderActions.click();
  await page.getByRole("menuitem", { name: "Undo file move" }).click();
  await expect(status).toContainText("Identity uncertain or file changed");
  await expect(xrow(page, "new-a.md")).toBeVisible();
  await expect(xrow(page, "b.md")).toBeVisible();
});

test("identical file search compares content rather than size alone", async ({ page, request }) => {
  await put(request, "dups/a.md", "same");
  await put(request, "dups/b.md", "same");
  await put(request, "dups/c.md", "else");
  await explorerAt(page, "dups/a.md", "dups");
  await page.locator(".explorer").getByRole("button", { name: "Folder actions" }).click();
  await page.getByRole("menuitem", { name: "Find identical files…" }).click();
  const report = page.getByRole("region", { name: "Identical files" });
  await expect(report).toContainText("a.md = b.md");
  await expect(report).not.toContainText("c.md");
});

test("move history survives reload and detects same-size changes with unchanged timestamps", async ({ page, request }) => {
  await put(request, "hist-persist/a.md", "AAAA");
  // Hold the listing timestamp constant to exercise content verification within one timestamp tick.
  await page.route("**/api/tree?**", async (route) => {
    if (new URL(route.request().url()).searchParams.get("path") !== "hist-persist") return route.continue();
    const response = await route.fetch();
    const entries = await response.json() as { modified?: number }[];
    await route.fulfill({ response, json: entries.map((entry) => ({ ...entry, modified: 12345 })) });
  });
  await explorerAt(page, "hist-persist/a.md", "hist-persist");
  await xrow(page, "a.md").click();
  await page.keyboard.press("F2");
  const rename = page.getByLabel("New name for a.md");
  await rename.fill("b.md");
  await rename.press("Enter");
  await expect(xrow(page, "b.md")).toBeVisible();
  await explorerAt(page, "hist-persist/b.md", "hist-persist");
  await page.locator(".explorer").getByRole("button", { name: "Folder actions" }).click();
  await expect(page.getByRole("menuitem", { name: /Undo file move/ })).toBeEnabled();
  await page.keyboard.press("Escape");
  await put(request, "hist-persist/b.md", "BBBB");
  await page.locator(".explorer").getByRole("button", { name: "Folder actions" }).click();
  await page.getByRole("menuitem", { name: /Undo file move/ }).click();
  await expect(page.locator(".explorer .status")).toContainText("Identity uncertain or file changed");
  await expect(xrow(page, "b.md")).toBeVisible();
});

test("a case-only rename lets the core check file identity even when both names exist", async ({page,request}) => {
  const folder="spelling-change";
  await put(request,folder+"/sample.md");
  await explorerAt(page,folder+"/sample.md",folder);
  // Simulate the positive existence response from a case-insensitive volume.
  await page.route("**/api/exists?**", route => {
    const path = new URL(route.request().url()).searchParams.get("path");
    return path === folder+"/Sample.md" ? route.fulfill({ json:true }) : route.continue();
  });
  await xrow(page,"sample.md").click();
  await page.keyboard.press("F2");
  const field = page.getByLabel("New name for sample.md");
  await field.fill("Sample.md");
  await field.press("Enter");
  await expect(xrow(page,"Sample.md")).toBeVisible();
  await expect(xrow(page,"sample.md")).toHaveCount(0);
});

test("invalid persisted move history is rejected", async ({ page, request }) => {
  await put(request, "hist-invalid/a.md", "a");
  await explorerAt(page, "hist-invalid/a.md", "hist-invalid");
  await xrow(page, "a.md").click();
  await page.keyboard.press("F2");
  await page.getByLabel("New name for a.md").fill("b.md");
  await page.getByLabel("New name for a.md").press("Enter");
  await expect(xrow(page, "b.md")).toBeVisible();
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("kandinsky.explorer.moves.v1:"))!;
    localStorage.setItem(key, JSON.stringify({ undo: [[{ from: "../outside", to: "victim" }]], redo: [] }));
  });
  await page.locator(".explorer").getByRole("button", { name: "Folder actions" }).click();
  await page.getByRole("menuitem", { name: /Undo file move/ }).click();
  await expect(page.locator(".explorer .status")).toContainText("history changed or is unavailable");
});

test("duplicate checking explains when Web Crypto is unavailable", async ({ page, request }) => {
  await page.addInitScript(() => { Object.defineProperty(Crypto.prototype, "subtle", { configurable: true, get: () => undefined }); });
  await put(request, "hist-no-crypto/a.md", "same");
  await put(request, "hist-no-crypto/b.md", "same");
  await explorerAt(page, "hist-no-crypto/a.md", "hist-no-crypto");
  await page.locator(".explorer").getByRole("button", { name: "Folder actions" }).click();
  await page.getByRole("menuitem", { name: "Find identical files…" }).click();
  await expect(page.getByRole("region", { name: "Identical files" })).toContainText("requires a secure browser context");
  await xrow(page, "a.md").click();
  await page.keyboard.press("F2");
  await page.getByLabel("New name for a.md").fill("c.md");
  await page.getByLabel("New name for a.md").press("Enter");
  await expect(page.locator(".explorer .status")).toContainText("Undo is unavailable");
  await page.locator(".explorer").getByRole("button", { name: "Folder actions" }).click();
  await page.getByRole("menuitem", { name: /Undo file move/ }).click();
  await expect(page.locator(".explorer .status")).toContainText("Identity uncertain or file changed");
  await expect(xrow(page, "c.md")).toBeVisible();
});
