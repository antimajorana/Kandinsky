import { test, expect, type APIRequestContext } from "@playwright/test";

// The vault remembers the sidebar width and collapsed state, preserving older fields
// (.kandinsky/cache/shell.json), not the browser's storage: the desktop app and a browser tab agree.
const H = { "x-kandinsky": "1" };
const FILE = ".kandinsky/cache/shell.json";
async function restore(request: APIRequestContext, on: boolean) {
  const d = await (await request.get("/api/config", { headers: H })).json();
  d.config.ui.restore_layout = on;
  expect((await request.put("/api/config", { headers: H, data: d.config })).ok()).toBeTruthy();
}
const saved = async (request: APIRequestContext) => JSON.parse((await (await request.get(`/api/file?path=${FILE}`, { headers: H })).json()).text ?? "{}");
test.afterEach(async ({ request }) => {
  await restore(request, false);
  await request.put("/api/file", { headers: H, data: { path: FILE, text: "{}" } });
  await request.put("/api/file", { headers: H, data: { path: ".kandinsky/cache/layout.json", text: "null" } });
});

test("a fresh window takes the sidebar's state from the vault's file and writes changes back", async ({ page, request }) => {
  await restore(request, true);
  const legacy = { kind: "outline", height: 260, visible: true };
  await request.put("/api/file", { headers: H, data: { path: FILE, text: JSON.stringify({ sidebar: { width: 300, collapsed: true }, sidePanel: legacy }) } });
  await page.goto("/"); // a new browser profile: nothing in its own storage
  const slot = page.getByTestId("sidebar").locator("xpath=..");
  await expect.poll(async () => (await slot.boundingBox())!.width).toBeLessThan(80); // collapsed, as the file says
  await page.getByTestId("sidebar-toggle").click();
  await expect.poll(async () => (await slot.boundingBox())!.width).toBe(300);
  await expect.poll(async () => (await saved(request)).sidebar?.collapsed).toBe(false);
  expect((await saved(request)).sidePanel).toEqual(legacy);
});
test("a sidebar click during startup keeps the saved width and the new collapsed state", async ({page, request}) => {
  await restore(request, true);
  const text = JSON.stringify({sidebar: {width: 312, collapsed: false}});
  expect((await request.put("/api/file", {headers:H, data:{path:FILE, text}})).ok()).toBeTruthy();
  const shellFile = (url: URL) => url.pathname === "/api/file" && url.searchParams.get("path") === FILE;
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route(shellFile, async route => { await hold; await route.continue(); }, {times: 1});
  const toggle = page.getByTestId("sidebar-toggle");
  try {
    await Promise.all([page.waitForRequest(req => shellFile(new URL(req.url()))), page.goto("/")]);
    await toggle.click();
    await expect(toggle).toHaveAccessibleName("Keep sidebar open");
  } finally { release(); }
  await page.getByText("Finish the GW notes.").waitFor();
  await expect.poll(async () => (await saved(request)).sidebar).toMatchObject({width: 312, collapsed: true});
  await expect(toggle).toHaveAccessibleName("Keep sidebar open");
});

test("saving the sidebar merges a competing window's zoom instead of replacing its file", async ({page, request}) => {
  await restore(request, true);
  const initial = { sidebar: { width: 300, collapsed: true } };
  await request.put("/api/file", {headers: H, data: {path:FILE, text: JSON.stringify(initial)}});
  let bumped = false;
  const tags: string[] = [];
  await page.route("**/api/file", async route => {
    const req = route.request();
    if (req.method() === "PUT" && req.postDataJSON().path === FILE) {
      tags.push(req.headers()["if-match"]);
      if (!bumped) {
        bumped = true;
        await request.put("/api/file", {headers:H, data: {path:FILE, text:JSON.stringify({
          sidebar: {width: 318, collapsed: true}, paneZoom: {"editor:journal.md": 2}, extra: "kept",
        })}});
      }
    }
    await route.continue();
  });
  await page.goto("/");
  const slot = page.getByTestId("sidebar").locator("xpath=..");
  await expect.poll(async () => (await slot.boundingBox())!.width).toBeLessThan(80);
  await page.getByTestId("sidebar-toggle").click();
  await expect.poll(async () => (await saved(request)).sidebar?.collapsed).toBe(false);
  expect(tags[0]).toMatch(/^"file-/);
  expect(tags[1]).toMatch(/^"file-/);
  expect(tags[1]).not.toBe(tags[0]);
  expect(await saved(request)).toMatchObject({sidebar: {width: 318, collapsed: false}, paneZoom: {"editor:journal.md": 2}, extra:"kept"});
});

test("a broken preferences file survives opening and closing the sidebar", async ({page,request}) => {
  await restore(request, true);
  const text = '{"unfinished":';
  expect((await request.put("/api/file", {headers:H, data:{path:FILE, text}})).ok()).toBeTruthy();
  await page.goto("/");
  // Start with Home open so both writes exercise the unreadable file after startup.
  await page.getByText("Finish the GW notes.").waitFor();
  const toggle = page.getByTestId("sidebar-toggle");
  for (const nextLabel of ["Keep sidebar open", "Collapse sidebar"]) {
    await Promise.all([
      page.waitForEvent("console", message => message.text().includes("shell prefs not saved")),
      toggle.click(),
    ]);
    await expect(toggle).toHaveAccessibleName(nextLabel);
    const file = await request.get("/api/file", {headers:H, params:{path:FILE}});
    expect((await file.json()).text).toBe(text);
  }
});
