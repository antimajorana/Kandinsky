import { test, expect, type Page } from "@playwright/test";
import { openFile } from "./open";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { WS } from "../playwright.config";

// The other vaults in the explorer (lib/other-vaults.ts). The other vault is a second real core (`kandinsky
// serve`), reached at `/v/second/` as the desktop's one core serves it: the page's calls there are passed to it.
const SECOND = `${WS}-second`;
const positionPath = "notes/reading-position.md";
const positionText = Array.from({length: 70}, (_,i) => "Line " + (i + 1)).join("\n");
const PORT = 7741;
const KANDINSKY = process.env.KANDINSKY_SERVER_CMD ?? fileURLToPath(new URL("../../target/debug/kandinsky", import.meta.url));
let core: ChildProcess;

test.beforeAll(async () => {
  rmSync(SECOND, { recursive: true, force: true });
  mkdirSync(join(SECOND, "notes"), { recursive: true });
  writeFileSync(join(SECOND,positionPath), positionText);
  writeFileSync(join(SECOND, "notes", "elsewhere.md"), "# Elsewhere\n\nIn the second vault.\n");
  core = spawn(KANDINSKY, ["serve", SECOND, "--port", String(PORT)], {
    env: { ...process.env, KANDINSKY_NO_BROWSER: "1", KANDINSKY_VAULTS: `${SECOND}-vaults.toml`, KANDINSKY_SECRETS_DIR: `${SECOND}-secrets`, KANDINSKY_SERVER_CONFIG: `${SECOND}-server.toml`, KANDINSKY_SERVER_STATE: `${SECOND}-server.json`, KANDINSKY_AGENTS_FILE: `${SECOND}-agents.json` },
    stdio: "ignore",
  });
  await expect.poll(() => fetch(`http://127.0.0.1:${PORT}/api/workspace`, { headers: { "x-kandinsky": "1" } }).then((r) => r.ok, () => false), { timeout: 60_000 }).toBe(true);
});
test.afterAll(() => { core?.kill(); });

/** This core lists the second vault at `/v/second/`, and the page's calls there go to it. */
async function serveSecond(page: Page) {
  await page.route("**/api/vaults", (r) => r.fulfill({ json: { current: WS, manage: true, vaults: [{ name: "Second", path: SECOND, last_opened: 1, missing: false, url: "/v/second/", warm: false }] } }));
  await page.route("**/v/second/api/**", async (r) => {
    const u = new URL(r.request().url());
    r.fulfill({ response: await r.fetch({ url: `http://127.0.0.1:${PORT}${u.pathname.replace("/v/second", "")}${u.search}` }) });
  });
}

test("another vault's files in the explorer: browsed, a note edited and saved back there, a change made there meanwhile not overwritten", async ({ page }) => {
  await serveSecond(page);
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.keyboard.press("F1");
  await page.keyboard.type("the explorer");
  await page.getByTestId("palette").getByText("Files: the explorer (vault, SSH hosts, servers)", { exact: true }).click();
  const pane = page.locator(".explorer");
  const row = (name: string) => pane.locator(".x-row", { has: page.locator(".label", { hasText: new RegExp(`^${name.replace(/[.[\]]/g, "\\$&")}$`) }) });

  await pane.getByRole("button", { name: "Places" }).click();
  await page.getByRole("dialog", { name: "Places" }).getByRole("button", { name: "Second", exact: true }).click();
  await row("notes").dblclick();
  await row("elsewhere.md").dblclick();
  const ed = page.locator(".dv-active-group .cm-editor");
  await expect(ed).toContainText("In the second vault.");
  await ed.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  if (await page.locator(".cm-fat-cursor").count()) await page.keyboard.press("o"); // vim: a new line, insert mode
  else await page.keyboard.press("Enter");
  await page.keyboard.type("Edited from the first.");
  await page.keyboard.press("Control+s");
  const file = join(SECOND, "notes", "elsewhere.md");
  await expect.poll(() => readFileSync(file, "utf8")).toContain("Edited from the first.");
  await expect(page.locator(".toast", { hasText: "Saved" })).toBeVisible();

  // changed in the second vault meanwhile: refused, said so, and a click saves over it
  writeFileSync(file, "# Elsewhere\n\nChanged in the second vault itself.\n");
  await page.keyboard.type(" Again.");
  await page.keyboard.press("Control+s");
  const notice = page.getByText(/changed in second since it was opened here/);
  await expect(notice).toBeVisible({ timeout: 15_000 });
  expect(readFileSync(file, "utf8")).toContain("Changed in the second vault itself.");
  await page.locator(".toast", { has: notice }).getByRole("button", { name: "Save over it" }).click();
  await expect.poll(() => readFileSync(file, "utf8")).toContain("Edited from the first. Again.");

});

test("the same relative path in another vault has its own reading position", async ({page, request}) => {
  expect((await request.put("/api/file", {headers:{"x-kandinsky":"1"}, data:{path:positionPath,text:positionText}})).ok()).toBe(true);
  await serveSecond(page);
  await page.route(/\/v\/second\/$/, async r => {
    const html = await (await r.fetch({url:new URL("/",r.request().url()).href})).text();
    await r.fulfill({contentType:"text/html", body:html.replace("<head>", '<head><script>window.__KANDINSKY_API__="/v/second"</script>')});
  });
  const open = async (url:string) => {
    await page.goto(url);
    // Both vaults share a storage origin. Let layout restoration activate
    // Home before opening the exact path so it cannot steal focus back.
    await page.getByRole("heading", { name: "Recent work" }).waitFor();
    type EditorWindow = Window & {__kandinsky?: {open(path: string): void}};
    await page.evaluate(path => (window as EditorWindow).__kandinsky!.open(path), positionPath);
    await expect(page.locator(`.live-cm[data-note="${positionPath}"].cm-focused`)).toBeVisible();
  };
  await open("/");
  await page.keyboard.press("Control+End");
  await expect(page.locator(".cm-activeLine")).toContainText("Line 70");
  await page.keyboard.press("Control+w");
  await expect(page.locator(".cm-content:visible")).toHaveCount(0);
  await open("/v/second/");
  await expect(page.locator(".cm-activeLine")).toHaveText("Line 1");
  await page.keyboard.press("Control+w");
  await expect(page.locator(".cm-content:visible")).toHaveCount(0);
  await open("/");
  await expect(page.locator(".cm-activeLine")).toContainText("Line 70");
});

test("a vault switch in this window starts the other vault's tabs: this vault's tabs and terminals stay behind, no tab is closed as gone", async ({ page }) => {
  await serveSecond(page);
  // the second vault's page as the one core serves it: the app with its API at /v/second (server.rs with_base)
  await page.route(/\/v\/second\/$/, async (r) => {
    const html = await (await r.fetch({ url: new URL("/", r.request().url()).href })).text();
    r.fulfill({ contentType: "text/html", body: html.replace("<head>", '<head><script>window.__KANDINSKY_API__="/v/second"</script>') });
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, "paste.md");
  await expect(page.locator(".cm-content")).toContainText("A figure goes here");
  await page.waitForTimeout(800); // the layout saved (400 ms after a change)

  await page.evaluate(() => location.replace("/v/second/")); // as lib/vaults.ts switches
  await page.waitForURL(/\/v\/second\/$/);
  await page.waitForTimeout(2000);
  await expect(page.locator(".dv-tab", { hasText: /^paste$/ })).toHaveCount(0);
  await expect(page.locator(".toast", { hasText: "A tab closed" })).toHaveCount(0);

  // and back: this window's tabs of the first vault are there again
  await page.goto("/");
  await expect(page.locator(".dv-tab", { hasText: /^paste$/ })).toHaveCount(1);
});
