import { test, expect, type APIRequestContext } from "@playwright/test";

// The sidebar's width / collapsed state and the left-bar side panel's choice are a file of the vault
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
  await request.put("/api/file", { headers: H, data: { path: FILE, text: JSON.stringify({ sidebar: { width: 300, collapsed: true } }) } });
  await page.goto("/"); // a new browser profile: nothing in its own storage
  const slot = page.getByTestId("sidebar").locator("xpath=..");
  await expect.poll(async () => (await slot.boundingBox())!.width).toBeLessThan(80); // collapsed, as the file says
  await page.getByTestId("sidebar-toggle").click();
  await expect.poll(async () => (await slot.boundingBox())!.width).toBe(300);
  await expect.poll(async () => (await saved(request)).sidebar?.collapsed).toBe(false);
  expect((await saved(request)).sidePanel).toMatchObject({ kind: "files" });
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
          ...initial, paneZoom: {"editor:journal.md": 2}, extra: "kept",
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
  expect(await saved(request)).toMatchObject({paneZoom: {"editor:journal.md": 2}, extra:"kept"});
});

test("a broken preferences file survives opening and closing the sidebar", async ({page,request}) => {
  await restore(request, true);
  const text = '{"unfinished":';
  await request.put("/api/file", {headers:H, data:{path:FILE, text}});
  const refused = page.waitForEvent("console", message => message.text().includes("shell prefs not saved"));
  await page.goto("/");
  await page.getByTestId("sidebar-toggle").click();
  await refused;
  const file = await request.get("/api/file", {headers:H, params:{path:FILE}});
  expect((await file.json()).text).toBe(text);
});
