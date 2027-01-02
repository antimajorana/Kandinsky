import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { openFile } from "./open";
import { vaultLook } from "./look";

// Settings as pages (docs/guides/SETTINGS.md): a page per area with
// features to try and options, search across pages, modified/reset, look options applied live,
// a page as a block in a .page file, and plugins switched off from Settings.
const H = { "x-kandinsky": "1" };
const cfg = async (request: APIRequestContext) => (await (await request.get("/api/config", { headers: H })).json()).config;
const nav = (page: Page) => page.getByRole("navigation", { name: "Settings pages" });

async function openSettings(page: Page) {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.keyboard.press("Meta+,");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
}

test.beforeEach(({ page }) => vaultLook(page)); // these change the vault's look and expect the page to follow
test("unreadable settings offer repair and a retry without writing defaults", async ({page}) => {
  let broken = true, writes = 0;
  await page.route("**/api/config", route => {
    if (route.request().method() !== "GET") writes++;
    return broken ? route.fulfill({status: 400, json: {error:"Invalid workspace configuration"}}) : route.continue();
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.keyboard.press("Meta+,");
  const retry = page.getByRole("button", {name:"Try again", exact:true});
  await expect(page.getByRole("heading", {name:"Couldn’t load workspace settings"})).toBeVisible();
  await expect(page.getByRole("button", {name:"Open settings file"})).toBeVisible();
  await retry.click();
  await expect(retry).toBeEnabled();
  broken = false;
  await retry.press("Enter");
  await expect(page.getByTestId("settings-nav-appearance")).toBeVisible();
  await expect(page.getByLabel("Search settings", {exact:true})).toBeFocused();
  await expect(retry).toHaveCount(0);
  expect(writes).toBe(0);
});

for (const commit of ["deadbeef", "", "unknown"]) {
  test(`About links to source only for a known revision (${commit || "empty"})`, async ({ page }) => {
    await page.route("**/api/version", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), version: "0.0.0-test", commit } });
    });
    await openSettings(page);
    await nav(page).getByRole("button", { name: /^Appearance/ }).click();
    await expect(page.getByTestId("kandinsky-version")).toHaveCount(0);
    await page.getByTestId("settings-nav-about").click();
    await expect(page.getByTestId("kandinsky-version")).toContainText("0.0.0-test");
    await expect(page.getByText("Public beta", { exact: true })).toHaveCount(0);
    const source = page.getByTestId("kandinsky-credit").getByRole("link", { name: "Source code" });
    if (commit === "deadbeef") {
      await expect(source).toHaveAttribute("href", "https://github.com/antimajorana/Kandinsky/tree/deadbeef");
    } else {
      await expect(source).toHaveCount(0);
    }
  });
}

test("About copies only build identifiers and opens beta feedback outside the desktop app", async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { __kandinskyDesktop: true }));
  await page.route("**/api/version", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: {
      ...await response.json(), version: "0.11.0-beta.1", commit: "facefeed", ui: "fedcba098765", plugin_api: 12,
      vault: "Personal notes", path: "notes/private.md",
    } });
  });
  const opened: string[] = [];
  await page.route("**/api/open-outside", async (route) => {
    opened.push(route.request().postDataJSON().url);
    await route.fulfill({ status: 204 });
  });
  await openSettings(page);
  await page.getByPlaceholder("Search settings…").fill("report a bug");
  await page.locator("main").getByRole("button", { name: /About & feedback/ }).click();
  await expect(page.getByText("Public beta", { exact: true })).toBeVisible();
  const copied: string[] = [];
  await page.exposeFunction("recordCopy", (text: string) => { copied.push(text); });
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: Reflect.get(window, "recordCopy") } });
  });
  await page.getByRole("button", { name: "Copy version" }).click();
  await expect(page.getByText("Version copied.", { exact: true })).toBeVisible();
  expect(copied).toEqual(["Kandinsky 0.11.0-beta.1 · commit facefeed · interface fedcba098765 · plugin API 12"]);
  const repo = "https://github.com/antimajorana/Kandinsky";
  for (const [i, [name, path]] of [
    ["View releases", "/releases"],
    ["Report a bug", "/issues/new?template=bug.yml"],
    ["Give feedback", "/issues/new?template=feedback.yml"],
  ].entries()) {
    await page.getByRole("link", { name: new RegExp(name) }).click();
    await expect.poll(() => opened[i]).toBe(repo + path);
  }
});

test("the 7 streamlined settings categories render cleanly with Advanced folded", async ({ page }) => {
  await openSettings(page);
  for (const name of ["Appearance", "Editor & Notes", "Calendar & Daily Notes", "Files & Links", "PDF & Citations", "Shortcuts", "Extensions"]) {
    await nav(page).getByRole("button", { name: new RegExp(`^${name.replace(/[&]/g, "\\$&")}`) }).click();
    await expect(page.locator("main article h2")).toContainText(name);
  }
  await nav(page).getByRole("button", { name: /^Extensions/ }).click();
  await page.getByTestId("settings-advanced").locator("> summary").click();
  await expect(page.getByText("Where the terminal panel docks")).toBeVisible();
});

test("search spans pages and matches descriptions", async ({ page }) => {
  await openSettings(page);
  await page.getByPlaceholder("Search settings…").fill("in code files"); // words of line_numbers' description
  await expect(page.locator('.row[data-path="editor.line_numbers"]')).toBeVisible();
});

test("a competing edit between reset and save leaves both settings intact", async ({page, request}) => {
  const before = await cfg(request);
  try {
    const current = await cfg(request);
    current.ui.accent = "#137957";
    expect((await request.put("/api/config", {headers: H, data: current})).ok()).toBe(true);
    await openSettings(page);
    await page.getByRole("textbox", { name: "Search settings" }).fill("modified accent");
    await page.route("**/api/config", async route => {
      if (route.request().method() === "PUT") {
        current.vim = !current.vim;
        expect((await request.put("/api/config", {headers: H, data: current})).ok()).toBe(true);
      }
      await route.continue();
    });
    await page.locator('.row[data-path="ui.accent"] .reset').click();
    await expect(page.getByRole("alert").filter({hasText:"Setting not reset"})).toBeVisible();
    expect(await cfg(request)).toMatchObject({vim:current.vim, ui:{accent: "#137957"}});
  } finally { await request.put("/api/config", { headers:H, data:before }); }
});

test("changed settings can be narrowed, reset and undone without overwriting a newer edit", async ({page, request}) => {
  const before = await cfg(request);
  const write = async (accent: string) => {
    const config = await cfg(request);
    config.ui.accent = accent;
    expect((await request.put("/api/config", {headers: H, data: config})).ok()).toBe(true);
  };
  try {
    await write("#137957");
    await openSettings(page);
    await page.getByRole("button", {name: "Show changed settings"}).click();
    const search = page.getByRole("textbox", { name: "Search settings" });
    await expect(search).toHaveValue("modified ");
    await search.fill("modified accent");
    const reset = page.locator('.row[data-path="ui.accent"] .reset');
    const undo = page.locator(".toast").getByRole("button", {name:"Undo"});
    await reset.click();
    await expect.poll(async () => (await cfg(request)).ui.accent).toBe("");
    await undo.click();
    await expect.poll(async () => (await cfg(request)).ui.accent).toBe("#137957");
    await reset.click();
    await expect(undo).toBeVisible();
    await write("#1166bb");
    await undo.click();
    await expect(page.getByRole("alert").filter({hasText:"Could not undo reset"})).toBeVisible();
    expect((await cfg(request)).ui.accent).toBe("#1166bb");
  } finally { await request.put("/api/config", { headers:H, data:before }); }
});

test("accent colour applies live and resets to the theme's", async ({ page, request }) => {
  await openSettings(page);
  await nav(page).getByRole("button", { name: "Appearance" }).click();
  await page.getByTestId("settings-advanced").locator(":scope > summary").click();
  const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
  const before = await accent();
  const box = page.locator('[id="ui.accent"]');
  await box.fill("#ff5500");
  await box.press("Enter");
  await box.blur();
  await expect.poll(accent).toBe("#ff5500");
  await expect.poll(async () => (await cfg(request)).ui.accent).toBe("#ff5500");
  await page.locator('.row[data-path="ui.accent"]').getByRole("button", { name: /reset/ }).click();
  await expect.poll(accent).toBe(before);
  await expect.poll(async () => (await cfg(request)).ui.accent).toBe("");
});

test("colour schemes are swatches, by day and by night; an empty accent shows the scheme's", async ({ page, request }) => {
  await openSettings(page);
  await nav(page).getByRole("button", { name: "Appearance" }).click();
  await page.getByTestId("settings-advanced").locator(":scope > summary").click();
  const day = page.locator('[id="ui.palette"]');
  await expect(day.locator(".pal-sample")).not.toHaveCount(0);
  await day.getByRole("radio", { name: /sage/i }).click();
  await expect.poll(async () => (await cfg(request)).ui.palette).toBe("sage");
  // the night's list starts with "as by day"; each swatch is drawn dark
  const night = page.locator('[id="ui.palette_dark"]');
  await expect(night.getByRole("radio").first()).toContainText("as by day");
  await expect(night.locator('.pal-sample[data-theme="dark"]')).not.toHaveCount(0);
  // the accent's picker holds the colour in use, not a stand-in
  const used = await page.evaluate(() => { const s = document.createElement("span"); s.style.color = "var(--accent)"; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; });
  const shown = await page.locator('.row[data-path="ui.accent"] input[type="color"]').inputValue();
  const hex = used.match(/\d+/g)!.slice(0, 3).map((x) => Number(x).toString(16).padStart(2, "0")).join("");
  expect(shown).toBe(`#${hex}`);
  await page.locator('.row[data-path="ui.palette"]').getByRole("button", { name: /reset/ }).click();
});

test("the keyboard page lists every command with a rebindable shortcut", async ({ page }) => {
  await openSettings(page);
  await nav(page).getByRole("button", { name: /^Shortcuts/ }).click();
  await page.getByLabel("Filter shortcuts").fill("command palette");
  await expect(page.getByRole("button", { name: "Shortcut for Command palette" })).toContainText("Super");
});

test("a settings page is a block in a .page file", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: "notes/tune.page", text: "title: Tune\nrows:\n  - [{ view: settings, page: terminal }]\n" } });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, "tune.page");
  await page.locator(".settings-block").getByTestId("settings-advanced").locator("> summary").click();
  await expect(page.locator(".settings-block").getByText("Where the terminal panel docks")).toBeVisible();
  await request.put("/api/file", { headers: H, data: { path: "notes/tune.page", text: "" } });
});

test("a plugin switched off in Settings saves plugins.off", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: ".kandinsky/plugins/offable/plugin.toml", text: 'title = "Offable"\nicon = "table"\n' } });
  await request.put("/api/file", { headers: H, data: { path: ".kandinsky/plugins/offable/view.js", text: "export default (host) => { host.textContent = 'offable'; };\n" } });
  await openSettings(page);
  await nav(page).getByRole("button", { name: /^Extensions/ }).click();
  const sw = page.getByRole("switch", { name: "Plugin Offable" });
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await sw.click();
  await expect.poll(async () => (await cfg(request)).plugins.off).toContain("offable");
  await sw.click();
  await expect.poll(async () => (await cfg(request)).plugins.off).not.toContain("offable");
  await request.post("/api/plugins/offable/remove", { headers: H });
});

// Found by clicking every button of every page: a choice detected twice (or "" both as Default and as
// a detected value) gave the list duplicate keys, and the control stopped answering. (The detected lists were the
// Terminal page's Claude installs; since the agent is a plugin's, they are the fonts of Appearance.)
test("the detected-choice lists open without an error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openSettings(page);
  await nav(page).getByRole("button", { name: /^Appearance/ }).click();
  await page.getByTestId("settings-advanced").locator(":scope > summary").click();
  const art = page.locator('article[data-page="appearance"]');
  const lists = art.locator(".row", { hasText: /detected/ }).locator('button[aria-haspopup="listbox"]');
  await expect(lists.first()).toBeVisible({ timeout: 15000 }); // the detected choices arrive after the page
  for (let i = 0; i < await lists.count(); i++) {
    await lists.nth(i).click();
    await page.waitForTimeout(150);
    await page.keyboard.press("Escape");
  }
  expect(errors).toEqual([]);
});

test("the vim keys, formatting bar, formula preview, code bar and git gutter are on their pages", async ({ page }) => {
  await openSettings(page);
  await nav(page).getByRole("button", { name: /^Editor & Notes/ }).click();
  for (const name of [/Vim keys/i, /Format bar/i, /Math preview/i, /^Notes folder$/]) await expect(page.getByText(name).first()).toBeVisible();
  await nav(page).getByRole("button", { name: /^Extensions/ }).click();
  await page.getByTestId("settings-advanced").locator("> summary").click();
  await expect(page.getByText(/Live editing|Terminal|LSP/i).first()).toBeVisible();
});

test("the options of the main features are on their pages, named so they read", async ({ page, request }) => {
  await openSettings(page);
  const labels: [RegExp, string[]][] = [
    [/^Editor & Notes/, ["Default template (a plain note starts from it)", "Notes folder"]],
    [/^Calendar & Daily Notes/, ["Daily log folder", "Daily log template"]],
  ];
  for (const [p, names] of labels) {
    await nav(page).getByRole("button", { name: p }).first().click();
    for (const n of names) await expect(page.locator("label", { hasText: new RegExp(`^${n.replace(/[()]/g, "\\$&")}$`) })).toBeVisible();
  }

  const before = await cfg(request);
  try {
    expect((await request.put("/api/config", { headers: H, data: { ...before, draw: { ...before.draw, page_format: "a5" } } })).ok()).toBeTruthy();
    await page.reload();
    await page.getByText("Finish the GW notes.").waitFor();
    await page.keyboard.press("Meta+Shift+D");
    await expect(page.getByPlaceholder("New drawing: its pages…")).toHaveCount(0);
    await page.getByTestId("palette").getByText("Blank", { exact: true }).click();
    await expect(page.locator(".excalidraw").first()).toBeVisible({ timeout: 20000 });
  } finally {
    await request.put("/api/config", { headers: H, data: before });
  }
});
