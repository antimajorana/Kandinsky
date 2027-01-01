import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

// Calm consumer default (developer_mode = false) vs Developer mode (developer_mode = true),
// plus error toast humanization / Copy details (R4) and structured template_rules / list editors (R5).
const H = { "x-kandinsky": "1" };
const cfg = async (request: APIRequestContext) => (await (await request.get("/api/config", { headers: H })).json()).config;
const nav = (page: Page) => page.getByRole("navigation", { name: "Settings pages" });
const side = (page: Page) => page.getByTestId("sidebar");

test("calm default (developer_mode = false) hides developer chrome and reveals it when toggled on", async ({ page, request }) => {
  const before = await cfg(request);
  try {
    await request.put("/api/file", {
      headers: H,
      data: {
        path: ".obsidian/plugins/better-word-count/manifest.json",
        text: JSON.stringify({ id: "better-word-count", name: "Better Word Count", version: "0.10.1" }),
      },
    });
    await request.put("/api/file", {
      headers: H,
      data: {
        path: ".obsidian/plugins/templater-obsidian/manifest.json",
        text: JSON.stringify({ id: "templater-obsidian", name: "Templater", version: "2.0.0" }),
      },
    });
    await request.put("/api/file", {
      headers: H,
      data: {
        path: ".kandinsky/plugins/rail_consumer/plugin.toml",
        text: 'title = "Consumer Mail"\nrail = true\nicon = "mail"\n',
      },
    });
    await request.put("/api/file", {
      headers: H,
      data: {
        path: ".kandinsky/plugins/rail_consumer/view.js",
        text: 'export default (host) => { host.textContent = "consumer"; };\n',
      },
    });
    await request.put("/api/file", {
      headers: H,
      data: {
        path: ".kandinsky/plugins/solver/plugin.toml",
        text: 'title = "Solver"\nrail = true\nicon = "sigma"\n',
      },
    });
    await request.put("/api/file", {
      headers: H,
      data: {
        path: ".kandinsky/plugins/solver/view.js",
        text: 'export default (host) => { host.textContent = "solver"; };\n',
      },
    });
    expect(
      (await request.put("/api/config", { headers: H, data: { ...before, developer_mode: false, vim: false, ui: { ...before.ui, palette: "plain" } } })).ok(),
    ).toBeTruthy();

    await page.route("**/api/plugins/available", async (route) => {
      // Local and remote catalogs can contain different plugins. Exercise both
      // permission states regardless of which catalog the runner can reach.
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          { id: "weather", title: "Weather", version: "0.1.0", tier: "beta", url: "/plugins/weather", runs_here: true, description: "Local forecast", permissions: { net: ["api.open-meteo.com"], secrets: false, exec: [] }, has_helper: true },
          { id: "pomodoro", title: "Pomodoro", version: "0.1.0", tier: "beta", url: "/plugins/pomodoro", runs_here: true, description: "Focus timer", permissions: { net: [], secrets: false, exec: [] }, has_helper: false },
        ]),
      });
    });

    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();

    // 1. Calm NotionSidebar: Search, Home, Calendar, Library, Pages, Trash, Settings (and Favorites when bookmarked)
    const sb = side(page);
    await expect(sb.getByRole("button", { name: "Search", exact: true })).toBeVisible();
    await expect(sb.getByTestId("apps").getByRole("button", { name: "Home", exact: true })).toBeVisible();
    await expect(sb.getByTestId("nav-calendar")).toBeVisible();
    await expect(sb.getByTestId("nav-library")).toBeVisible();
    // Consumer plugins stay available. Retired plugins are absent in both modes.
    await expect(sb.getByTestId("apps").getByRole("button", { name: "Consumer Mail", exact: true })).toBeVisible();
    await expect(sb.getByTestId("apps").getByRole("button", { name: "Solver", exact: true })).toHaveCount(0);
    await expect(sb.locator(".tree-head .sec-label")).toHaveText("Files");
    await expect(sb.getByRole("button", { name: "Trash", exact: true })).toBeVisible();
    await expect(sb.getByRole("button", { name: "Settings", exact: true })).toBeVisible();

    await expect(sb.getByRole("button", { name: "Quick capture", exact: true })).toHaveCount(0);
    await expect(sb.getByRole("button", { name: "Notifications", exact: true })).toHaveCount(0);
    await expect(sb.getByRole("button", { name: "All pages", exact: true })).toHaveCount(0);
    await expect(sb.getByRole("button", { name: "Graph", exact: true })).toHaveCount(0);
    await expect(sb.getByRole("button", { name: "Plugins", exact: true })).toHaveCount(0);
    await expect(sb.getByTestId("sidebar-import")).toHaveCount(0);

    // 2. StatusBar: no Nootion Paper, no Σ Solver, no agy, no c_lint, no VIM chip when vim = false
    const status = page.locator("footer.status");
    await expect(status).not.toContainText(/nootion/i);
    await expect(status).not.toContainText(/solver/i);
    await expect(status).not.toContainText(/c_lint/i);
    await expect(status.getByTestId("agy-chip")).toHaveCount(0);
    await expect(status.getByTestId("vim-mode")).toHaveCount(0);

    // 3. Settings: 7 clean pages (Accounts gated behind developer_mode); dev fields/panels hidden; 6 curated palettes
    await page.keyboard.press("Meta+,");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(nav(page).getByRole("button", { name: "Accounts" })).toHaveCount(0);
    for (const label of ["Appearance", "Editor & Notes", "Calendar & Daily Notes", "Files & Links", "PDF & Citations", "Shortcuts", "Extensions"]) {
      await expect(nav(page).getByRole("button", { name: new RegExp(`^${label.replace(/[&]/g, "\\$&")}`) })).toBeVisible();
    }

    await nav(page).getByRole("button", { name: /^Appearance/ }).click();
    await page.getByTestId("settings-advanced").locator(":scope > summary").click();
    const dayPalettes = page.locator('[id="ui.palette"]');
    await expect(dayPalettes.getByRole("radio")).toHaveCount(6);
    await expect(dayPalettes.getByRole("radio", { name: /plain/i })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("button", { name: /More palettes/i })).toHaveCount(2);
    await expect(page.getByRole("button", { name: /More palettes/i }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "CSS snippets" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Custom CSS snippet/i })).toHaveCount(0);

    await nav(page).getByRole("button", { name: /^Editor & Notes/ }).click();
    await expect(page.locator('.row[data-path="vim"]')).toHaveCount(0);
    await expect(page.locator('.row[data-path="editor.code_bar"]')).toHaveCount(0);

    // 4. Settings → Extensions: no Solver/Antigravity promos, no dev buttons, optional store tucked in details, read-only .obsidian summary
    await nav(page).getByRole("button", { name: /^Extensions/ }).click();
    await expect(page.getByText("Solver App", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Google Antigravity", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Install from path…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New plugin" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New block" })).toHaveCount(0);
    const optionalGallery = page.getByTestId("browse-optional-extensions");
    await expect(optionalGallery).toBeVisible();
    await optionalGallery.locator("summary").click();
    await expect(optionalGallery.locator(".store")).toBeVisible();

    await expect(page.getByTestId("browse-extensions-tab")).toContainText("Browse Plugins");
    await page.getByTestId("browse-extensions-tab").click();
    await expect(page.locator(".badge.perm, .badge.perm-safe").first()).toBeVisible();

    await page.getByRole("button", { name: /Your Obsidian Plugins/ }).click();
    await expect(page.getByTestId("obsidian-readonly-summary")).toContainText("Related built-in features (1)");
    await expect(page.getByTestId("obsidian-readonly-summary")).toContainText(".obsidian/");
    await expect(page.getByRole("button", { name: /to Trash/i })).toHaveCount(0);

    // 5. Toggle Developer mode ON in Settings → Extensions and verify immediate reveal
    const devSwitch = page.getByRole("switch", { name: "Developer mode" });
    await expect(devSwitch).toHaveAttribute("aria-checked", "false");
    await devSwitch.click();
    await expect(devSwitch).toHaveAttribute("aria-checked", "true");

    await expect(status.getByTestId("agy-chip")).toHaveCount(0);
    await expect(nav(page).getByRole("button", { name: "Accounts" })).toBeVisible();
    await expect(sb.getByTestId("nav-calendar")).toBeVisible();
    await expect(sb.getByTestId("nav-library")).toBeVisible();
    await sb.getByRole("button", { name: "More tools" }).click();
    await expect(page.getByRole("menuitem", { name: "All pages" })).toHaveCount(0);
    for (const name of ["Notifications","Graph","Extensions","Portable workspaces","Vault health"]) {
      await expect(page.getByRole("menuitem", { name, exact: name !== "Graph" })).toBeVisible();
    }
    await page.keyboard.press("Escape");
    await expect(sb.getByTestId("sidebar-import")).toHaveCount(0);
    // Toggling Developer mode ON immediately loads installed dev-gated plugins without a manual reload
    await expect(sb.getByTestId("apps").getByRole("button", { name: "Solver", exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: /^Installed/ }).click();
    await expect(page.getByRole("switch", { name: "Plugin Solver" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Install from path…" })).toBeVisible();
    await expect(page.getByRole("button", { name: "New plugin" })).toBeVisible();
    await expect(page.getByRole("button", { name: "New block" })).toBeVisible();

    await page.getByTestId("settings-advanced").locator("> summary").click();
    await expect(page.getByText("Where the terminal panel docks")).toBeVisible();
    await expect(page.getByTestId("agents-panel")).toBeVisible();

    await nav(page).getByRole("button", { name: /^Editor & Notes/ }).click();
    await expect(page.locator('.row[data-path="vim"]')).toBeVisible();
  } finally {
    await page.unroute("**/api/plugins/available");
    await request.put("/api/config", { headers: H, data: before });
    await request.post("/api/plugins/rail_consumer/remove", { headers: H }).catch(() => {});
    await request.post("/api/plugins/solver/remove", { headers: H }).catch(() => {});
    await request.post("/api/fs/trash?path=.obsidian", { headers: H }).catch(() => {});
  }
});

test("R4 error toast strips raw HTTP prefixes and offers Copy details; R5 renders visual template_rules and list editors", async ({ page, request }) => {
  const before = await cfg(request);
  try {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();

    // R5: visual notes.template_rules editor & string[] chip editor
    await page.keyboard.press("Meta+,");
    await nav(page).getByRole("button", { name: /^Editor & Notes/ }).click();
    const rulesEditor = page.getByTestId("template-rules-editor");
    await expect(rulesEditor).toBeVisible();
    await rulesEditor.getByRole("button", { name: "+ Add rule" }).click();
    await rulesEditor.getByLabel("Rule 1 folder").fill("labs");
    await rulesEditor.getByLabel("Rule 1 folder").press("Tab");
    // Incomplete rule without template must NOT write `{ folder: "labs", template: "" }` to config.toml
    expect((await cfg(request)).notes.template_rules).toEqual([]);
    await rulesEditor.getByLabel("Rule 1 template").fill("lab-note");
    await rulesEditor.getByLabel("Rule 1 template").press("Tab");
    await expect.poll(async () => (await cfg(request)).notes.template_rules).toMatchObject([{ folder: "labs", template: "lab-note" }]);

    await nav(page).getByRole("button", { name: /^Files & Links/ }).click();
    const ignoreEditor = page.getByTestId("list-editor-ignore");
    await expect(ignoreEditor).toBeVisible();
    await ignoreEditor.getByPlaceholder("Add item…").fill("scratch-tmp");
    await ignoreEditor.getByRole("button", { name: "Add" }).click();
    await expect.poll(async () => (await cfg(request)).ignore).toContain("scratch-tmp");
    await ignoreEditor.getByRole("button", { name: "Remove scratch-tmp" }).click();
    await expect.poll(async () => (await cfg(request)).ignore).not.toContain("scratch-tmp");

    // R4: intercept PUT /api/config to trigger an error toast with HTTP prefix and inspect Copy details
    await page.route("**/api/config", (route) => {
      if (route.request().method() === "PUT") {
        return route.fulfill({ status: 500, contentType: "text/plain", body: "Simulated save failure" });
      }
      return route.continue();
    });
    await ignoreEditor.getByPlaceholder("Add item…").fill("fail-item");
    await ignoreEditor.getByRole("button", { name: "Add" }).click();

    const errToast = page.locator('.toast[data-kind="error"]').last();
    await expect(errToast).toBeVisible();
    await expect(errToast.locator(".msg")).toHaveText("Simulated save failure");
    await expect(errToast.locator(".msg")).not.toContainText("PUT /api/config");
    const copyBtn = errToast.getByRole("button", { name: "Copy details" });
    await expect(copyBtn).toBeVisible();
    await copyBtn.click();
  } finally {
    await page.unroute("**/api/config");
    await request.put("/api/config", { headers: H, data: before });
  }
});

test("live runtime & responsive visual health at desktop (1280x800) and mobile (390x844) with zero console/page/HTTP errors", async ({ page, request }) => {
  const before = await cfg(request);
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const badHttp: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("response", (r) => { if (r.status() >= 400 && !r.url().includes("/favicon")) badHttp.push(`${r.status()} ${r.url()}`); });

  try {
    expect(
      (await request.put("/api/config", {
        headers: H,
        data: { ...before, developer_mode: false, vim: false, ui: { ...before.ui, palette: "plain", theme: "light" } },
      })).ok(),
    ).toBeTruthy();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await expect(page.locator("html")).toHaveAttribute("data-palette", "plain");

    const shotDir = process.env.KANDINSKY_VISUAL_SHOTS;
    if (shotDir) {
      await page.screenshot({ path: `${shotDir}/desktop-plain-light.png` });
    }

    expect(
      (await request.put("/api/config", {
        headers: H,
        data: { ...before, developer_mode: false, vim: false, ui: { ...before.ui, palette: "plain", theme: "dark" } },
      })).ok(),
    ).toBeTruthy();
    await page.reload();
    await page.getByText("Finish the GW notes.").waitFor();
    if (shotDir) {
      await page.screenshot({ path: `${shotDir}/desktop-plain-dark.png` });
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.getByText("Finish the GW notes.").waitFor();
    if (shotDir) {
      await page.screenshot({ path: `${shotDir}/mobile-plain-dark.png` });
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(badHttp).toEqual([]);
  } finally {
    await request.put("/api/config", { headers: H, data: before });
  }
});

test("standalone .ipynb notebook executes Python cells when developer_mode = false without exposing agent send menus", async ({ page, request }) => {
  const before = await cfg(request);
  const ipynb = JSON.stringify({
    cells: [
      {
        cell_type: "code",
        execution_count: null,
        metadata: {},
        outputs: [],
        source: ["val = 6 * 7\n", "val"],
      },
    ],
    metadata: { kernelspec: { display_name: "Python 3", language: "python", name: "python3" } },
    nbformat: 4,
    nbformat_minor: 5,
  });
  try {
    await request.put("/api/file", { headers: H, data: { path: "notes/calc-default.ipynb", text: ipynb } });
    expect(
      (await request.put("/api/config", { headers: H, data: { ...before, developer_mode: false, vim: false } })).ok(),
    ).toBeTruthy();

    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await page.keyboard.press("Control+p");
    await page.getByTestId("palette").locator("input").fill("calc-default.ipynb");
    await page.keyboard.press("Enter");

    const pane = page.getByTestId("notebook-pane");
    await expect(pane).toBeVisible();
    await expect(pane.getByRole("button", { name: /Send ▾|Send Cell to Solver/i })).toHaveCount(0);

    await pane.getByRole("button", { name: "▶ Run Cell" }).click();
    await expect(pane.locator(".outputs")).toContainText("42", { timeout: 15000 });
  } finally {
    await request.put("/api/config", { headers: H, data: before });
    await request.post("/api/fs/trash?path=notes/calc-default.ipynb", { headers: H }).catch(() => {});
  }
});
