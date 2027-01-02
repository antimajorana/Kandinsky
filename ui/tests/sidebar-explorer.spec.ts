import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const headers = { "x-kandinsky": "1" };
const put = async (request: APIRequestContext, path: string) => {
  const response = await request.put("/api/file", { headers, data: { path, text: "# Explorer fixture\n" } });
  expect(response.ok()).toBe(true);
};
const row = (page: Page, path: string) => page.getByRole("tree", { name: "Vault files" }).locator(`[data-path="${path}"]`);
const action = (page: Page, name: string) => page.getByTestId("sidebar").getByRole("button", { name, exact: true });

async function start(page: Page) {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
}

test("folded Files defers remembered folders until they are shown", async ({ page, request }) => {
  const dir = "deferred-folder", note = dir + "/Plans.md";
  let listings = 0;
  try {
    await put(request, note);
    await page.addInitScript((name) => {
      localStorage.setItem("kandinsky.sidebar.v1", JSON.stringify({ width: 252, collapsed: false, folded: ["pages"] }));
      localStorage.setItem("kandinsky.tree.expanded", JSON.stringify([name]));
    }, dir);
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (url.pathname === "/api/tree" && url.searchParams.get("path") === dir) listings++;
    });
    await start(page);
    await expect(action(page, "Files")).toHaveAttribute("aria-expanded", "false");
    expect(listings).toBe(0);
    await action(page, "Files").click();
    await expect(row(page, note)).toBeVisible();
    expect(listings).toBe(1);
  } finally { await request.post("/api/fs/trash", { headers, params: { path: dir } }); }
});

test("New note follows the current folder and preserves an existing note with the same title", async ({ page, request }) => {
  const dir = "sidebar-near-note", original = `${dir}/Plans.md`, next = `${dir}/Plans 2.md`;
  try {
    await put(request, original);
    await start(page);
    await row(page, dir).click();
    await row(page, original).click();
    await expect(page.locator(`.live-cm[data-note="${original}"]`)).toBeVisible();
    await action(page, "New note").click();
    await expect(page.getByRole("dialog", { name: "New note" })).toContainText(`Saves in ${dir}/`);
    await page.getByRole("textbox", { name: "New note", exact: true }).fill("Plans.md");
    await page.keyboard.press("Enter");
    await expect(page.locator(`.live-cm[data-note="${next}"]`)).toBeVisible();
    const saved = await request.get("/api/file", { headers, params: { path: original } });
    expect((await saved.json()).text).toBe("# Explorer fixture\n");
  } finally { await request.post("/api/fs/trash", { headers, params: { path: dir } }); }
});

test("the tree reads custom note icons when their rows come into view", async ({page,request}) => {
  const dir = "icon-fixture";
  const notes = Array.from({length: 80}, (_,i) => `${dir}/row-${String(i).padStart(2,"0")}.md`);
  const read = new Set<string>();
  let inFlight = 0, peak = 0;
  const headersRead = new Map<string, string | undefined>();
  try {
    await put(request, notes[0]);
    await page.route("**/api/**", async route => {
      const url = new URL(route.request().url()), path = url.searchParams.get("path") ?? "";
      if (url.pathname === "/api/tree" && path === dir) {
        return route.fulfill({ json: notes.map((p,i) => ({name:p.slice(dir.length+1),path:p,kind:"file",ignored:false,size:i === 79 ? 900000 : 40})) });
      }
      if (notes.includes(path)) {
        if (url.pathname === "/api/exists") return route.fulfill({json:true});
        if (url.pathname === "/api/raw") {
          headersRead.set(path, route.request().headers().range);
          return route.fulfill({status:206, headers:{"content-range":"bytes 0-16383/900000"}, body:"---\nicon: +\n---\n".padEnd(16384,"a")});
        }
        if (url.pathname === "/api/file") {
          read.add(path);
          peak = Math.max(peak, ++inFlight);
          await new Promise(resolve => setTimeout(resolve, 50));
          inFlight--;
          return route.fulfill({json:{path,text:"---\nicon: ★\n---\n",mtime:1}});
        }
      }
      return route.continue();
    });
    await start(page);
    await row(page,dir).click();
    const first = row(page,notes[0]), last = row(page,notes[79]);
    await first.scrollIntoViewIfNeeded();
    await expect(first.locator(".custom-glyph")).toHaveText("★");
    await expect(row(page,notes[4]).locator(".custom-glyph")).toHaveText("★");
    expect(peak).toBeLessThanOrEqual(3);
    expect(read.has(notes[79])).toBe(false);
    expect(headersRead.has(notes[79])).toBe(false);
    await last.scrollIntoViewIfNeeded();
    await expect(last.locator(".custom-glyph")).toHaveText("+");
    expect(headersRead.get(notes[79])).toBe("bytes=0-16383");
    expect(read.has(notes[79])).toBe(false);
    expect(read.has(notes[40])).toBe(false);
  } finally { await request.post("/api/fs/trash", {headers,params:{path:dir}}); }
});

test("clipped favorites only request icons when scrolled into view", async ({page}) => {
  const notes = Array.from({length: 96}, (_, i) => `favorite-icons/note-${i}.md`);
  const reads: string[] = [];
  await page.route(/\/api\/(exists|file|raw)\?/, async route => {
    const url = new URL(route.request().url()), path = url.searchParams.get("path") ?? "";
    if (path === ".kandinsky/bookmarks.yaml") {
      if (url.pathname === "/api/exists") return route.fulfill({json: true});
      return route.fulfill({json:{path, text: JSON.stringify({pins: [], bookmarks: notes}), mtime: 1}});
    }
    if (!notes.includes(path)) return route.continue();
    reads.push(path);
    return route.fulfill({status: 206, body: "---\nicon: ★\n---\n"});
  });
  await start(page);
  const favorites = page.getByTestId("sidebar").locator(".fav-list .fav-row");
  await expect(favorites).toHaveCount(notes.length);
  await expect(favorites.first().locator(".fav-glyph")).toHaveText("★");
  expect(reads).not.toContain(notes[95]);
  await favorites.last().scrollIntoViewIfNeeded();
  await expect(favorites.last().locator(".fav-glyph")).toHaveText("★");
  expect(reads).not.toContain(notes[48]);
  await favorites.first().scrollIntoViewIfNeeded();
  await expect(favorites.first().locator(".fav-glyph")).toHaveText("★");
  expect(reads.filter(path => path === notes[0])).toHaveLength(1);
});

test("the Files toolbar sorts siblings and keeps folders first", async ({ page, request }) => {
  const dir = "sidebar-sort-fixture";
  try {
    for (const path of ["A.md", "M.md", "Z.md", "nested/one.md"]) await put(request, `${dir}/${path}`);
    // Keep distinct modification times even when the fixture files were written in the same second.
    await page.route("**/api/tree?**", async (route) => {
      if (new URL(route.request().url()).searchParams.get("path") !== dir) return route.continue();
      const response = await route.fetch();
      if (!response.ok()) return route.fulfill({ response });
      const listing = await response.json() as { name: string; modified?: number }[];
      const times: Record<string, number> = { "A.md": 10, "M.md": 30, "Z.md": 20 };
      await route.fulfill({ response, json: listing.map((entry) => ({ ...entry, modified: times[entry.name] ?? 0 })) });
    });
    await start(page);
    await row(page, dir).click();
    const children = page.getByRole("tree", { name: "Vault files" }).locator(`[data-path^="${dir}/"] .name`);
    await expect(children).toHaveText(["nested", "A", "M", "Z"]);

    const sort = action(page, "File options");
    const options = page.getByRole("menu", { name: "Sort files" });
    await sort.press("Enter");
    await page.getByRole("menuitem", { name: "Sort files…" }).click();
    await expect(options.getByRole("menuitem", { name: /Name \(A to Z\)/ })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(sort).toBeFocused();
    await expect(children).toHaveText(["nested", "Z", "M", "A"]);

    await sort.press("Enter");
    await page.getByRole("menuitem", { name: "Sort files…" }).click();
    await options.getByRole("menuitem", { name: "Last modified", exact: true }).click();
    await expect(children).toHaveText(["nested", "M", "Z", "A"]);
  } finally {
    // Let pending tree refreshes finish before trashing the folder they read.
    await page.unrouteAll({ behavior: "wait" });
    await request.post("/api/fs/trash", { headers, params: { path: dir } });
  }
});

test("the Files tree creates relative to the selected row and reveals a collapsed active note", async ({ page, request }) => {
  const dir = "sidebar-actions-fixture", nested = `${dir}/nested`, note = `${nested}/leaf.md`;
  try {
    await put(request, note);
    await start(page);
    const root = row(page, dir), folder = row(page, nested), leaf = row(page, note);
    await root.press("ArrowRight");
    await expect(root).toHaveAttribute("aria-expanded", "true");
    await expect(folder).toBeVisible();
    await root.press("ArrowRight");
    await expect(folder).toBeFocused();

    await folder.press("Shift+F10");
    await expect(page.getByRole("menuitem", { name: "New file here…", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(folder).toBeFocused();
    await action(page, "New folder").press("Enter");
    await page.getByRole("textbox", { name: `New folder in ${nested}/`, exact: true }).fill("created");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(row(page, `${nested}/created`)).toBeVisible();

    await leaf.click();
    await expect(page.locator(`.live-cm[data-note="${note}"] .cm-content`)).toBeVisible();
    const options = action(page, "File options");
    await options.press("Enter");
    await page.getByRole("menuitem", { name: "Collapse all folders" }).click();
    await expect(options).toBeFocused();
    await expect(root).toHaveAttribute("aria-expanded", "false");
    await expect(leaf).toHaveCount(0);

    await action(page, "Reveal current file").press("Enter");
    await expect(leaf).toBeInViewport();
    await expect(leaf).toHaveAttribute("aria-current", "true");
    await expect(leaf).toHaveAttribute("aria-level", "3");
  } finally {
    await request.post("/api/fs/trash", { headers, params: { path: dir } });
  }
});
