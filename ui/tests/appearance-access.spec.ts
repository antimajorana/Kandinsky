import { expect, test, type Page } from "@playwright/test";

async function appearance(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem("kandinsky.device-look.v1")) {
      localStorage.setItem("kandinsky.device-look.v1", JSON.stringify({ own: true, ui: {} }));
    }
  });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.keyboard.press("Meta+,");
  await page.getByRole("navigation", { name: "Settings pages" }).getByRole("button", { name: "Appearance" }).click();
}

// Check the actual theme tokens after the user's device overrides and the vault's appearance are combined.
const minContrast = (page: Page) => page.evaluate(() => {
  const luminance = (token: string) => {
    // Measure rendered sRGB. Production CSS minification shortens six-digit colours such as white.
    const sample = document.createElement("span");
    sample.style.color = "var(" + token + ", transparent)";
    document.body.append(sample);
    const colour = getComputedStyle(sample).color;
    sample.remove();
    const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(colour);
    if (!rgb) throw Error("Unexpected colour for " + token + " " + colour);
    return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
      const channel = Number(rgb[i + 1]) / 255;
      return sum + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    }, 0);
  };
  const ratio = (a: string, b: string) => {
    const l = luminance(a), r = luminance(b);
    return (Math.max(l, r) + 0.05) / (Math.min(l, r) + 0.05);
  };
  return Math.min(ratio("--accent", "--accent-fg"), ...["--text", "--text-muted", "--text-faint", "--link"].flatMap(
    token => [ratio(token, "--bg"), ratio(token, "--bg-alt")],
  ));
});

test("the theme gallery keeps readable contrast and respects device-only appearance", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", r => { if (r.method() === "PUT" && r.url().endsWith("/api/config")) writes.push(r.url()); });
  await appearance(page);
  const root = page.locator("html");
  const group = page.getByRole("group", { name: "Colour presets" });
  const system = group.getByRole("button", { name: "System", exact: true });
  await expect(system.locator('[data-theme="light"]')).toBeVisible();
  await expect(system.locator('[data-theme="dark"]')).toBeVisible();
  for (const [name, theme, palette] of [
    ["Light", "light", "plain"], ["Dark", "dark", "plain"], ["Warm paper", "light", "ink"],
    ["System", "light", "plain"], ["Monochrome", "light", "graphite"],
  ]) {
    const button = group.getByRole("button", { name, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(root).toHaveAttribute("data-palette", palette);
    await expect(root).toHaveAttribute("data-theme", theme);
    expect(await minContrast(page), name).toBeGreaterThanOrEqual(4.5);
  }
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await expect(root).toHaveAttribute("data-theme", "dark");
  expect(await minContrast(page)).toBeGreaterThanOrEqual(4.5);
  await page.reload();
  await expect(root).toHaveAttribute("data-palette", "graphite");
  expect(writes).toEqual([]);
});

test("a new settings query starts at the top and Enter edits a modified setting without targeting Reset", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("kandinsky.device-look.v1", JSON.stringify({ own: true, ui: { font_size: 17 } }));
  });
  await appearance(page);
  const box = page.getByRole("textbox", { name: "Search settings" });
  await box.fill("editor");
  const results = page.locator(".settings.searching main");
  await expect(results.locator(".hit").first()).toBeVisible();
  await results.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await results.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await box.fill("ui.");
  await expect(results).toHaveJSProperty("scrollTop", 0);
  await box.fill("modified ui.font_size");
  const row = results.locator('[data-path="ui.font_size"]');
  await expect(row.locator(".reset")).toBeVisible();
  await box.press("Enter");
  await expect(row.getByRole("slider")).toBeFocused();
  await expect(row.getByRole("spinbutton")).toHaveValue("17");
});

test("compact desktop navigation persists, and palette choices share one keyboard stop", async ({ page }) => {
  await appearance(page);
  await page.getByTestId("settings-advanced").locator(":scope > summary").press("Enter");
  const compact = page.getByRole("switch", { name: "Compact navigation" });
  const home = page.getByTestId("sidebar").getByTestId("nav-home");
  const normal = (await home.boundingBox())!.height;
  await compact.press("Space");
  await expect(compact).toBeChecked();
  await expect.poll(async () => (await home.boundingBox())!.height).toBeLessThan(normal);
  await expect(home).toHaveCSS("transition-duration", "0s");
  const swatches = page.locator('[id="ui.palette"]');
  await expect(swatches.locator('button[tabindex="0"]')).toHaveCount(1);
  await swatches.locator('button[tabindex="0"]').press("End");
  const last = swatches.getByRole("radio").last();
  await expect(last).toBeChecked();
  await expect(last).toBeFocused();
  await last.press("ArrowRight");
  await expect(swatches.getByRole("radio").first()).toBeChecked();
  await page.reload();
  await expect(home).toBeVisible();
  await expect.poll(async () => (await home.boundingBox())!.height).toBeLessThan(normal);
});

test("settings search finds device controls, handles synonyms and offers a way back when empty", async ({ page }) => {
  await appearance(page);
  const search = page.getByRole("textbox", { name: "Search settings" });
  const theme = page.locator('[id="ui.theme"]');
  await expect(theme).toBeHidden();
  await expect(page.getByRole("group", { name: "Colour presets" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Follow the system’s theme" })).toHaveCount(0);
  await search.fill("workspace layout");
  await page.locator(".hit .feat").filter({ hasText: "Workspace layout" }).press("Enter");
  await expect(page.getByRole("group", { name: "Workspace layout" }).getByRole("radio", { checked: true })).toBeFocused();
  await expect(page.getByTestId("settings-advanced")).toHaveJSProperty("open", false);
  await search.fill("dark mode");
  await expect(theme).toHaveCount(1);
  await search.fill("compact sidebar");
  const result = page.locator(".hit .feat").filter({ hasText: "Compact navigation" });
  await result.press("Enter");
  await expect(page.getByRole("switch", { name: "Compact navigation" })).toBeFocused();
  await search.fill("missing-setting-name");
  await search.press("ArrowDown");
  const reset = page.getByRole("button", { name: "Show all settings" });
  await expect(reset).toBeFocused();
  await reset.press("Enter");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
});

test("Settings finds the existing recovery and import tools by task", async ({page}) => {
  await appearance(page);
  const search = page.getByLabel("Search settings", {exact:true});
  await search.fill("backup");
  await page.getByRole("button", {name:/^Recovery Center/}).click();
  const dialog = page.getByRole("dialog", {name:"Recovery Center"});
  await dialog.getByRole("button", {name:"Close", exact:true}).click();
  await search.fill("migrate vault");
  await page.getByRole("button", {name:/^Import Notes/}).click();
  await expect(page.getByTestId("import-notes-modal")).toBeVisible();
});

test("narrow desktop settings keep the current page and return keyboard focus to its row", async ({ page }) => {
  await appearance(page);
  const pages = page.getByRole("navigation", { name: "Settings pages" });
  const search = pages.getByRole("textbox", { name: "Search settings" });
  const first = pages.locator("button.nav").first();
  await search.press("ArrowDown");
  await expect(first).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(search).toBeFocused();
  await page.setViewportSize({ width: 744, height: 800 });
  await expect(page.getByTestId("sidebar")).toBeVisible();
  const back = page.getByRole("button", { name: "All settings", exact: true });
  await expect(back).toBeVisible();
  await expect(pages).toBeHidden();
  await back.press("Enter");
  const current = pages.getByRole("button", { name: /Appearance/ });
  await expect(current).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(back).toBeFocused();
  await expect(page.getByRole("group", { name: "Colour presets" })).toBeVisible();
});

test("a long Recent tabs list can be filtered and opened from the keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  // The tab strip is ready before the editor has loaded. Finish loading the
  // active note while the user is already on the Recent tabs button.
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/file?*", async route => {
    if (new URL(route.request().url()).searchParams.get("path") === "props/panel.md") await held;
    await route.continue();
  });
  const files = ["notes/aids.md", "notes/tabstops.md", "notes/hubbard.md", "journal.md", "db/l1.md", "db/l2.md", "db/other.md", "notes/paste.md", "props/panel.md"];
  for (const path of files) {
    await page.evaluate(path => (window as any).__kandinsky.open(path), path);
    await expect(page.locator('.document-group .dv-tab .kandinsky-tab[title="' + path + '"]')).toBeVisible();
  }
  const recent = page.getByTestId("recent-tabs");
  await recent.focus();
  release();
  await expect(page.locator('.live-cm[data-note="props/panel.md"] .cm-content')).toBeVisible();
  await expect(recent).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(recent).toHaveAttribute("aria-expanded", "true");
  const search = page.getByRole("searchbox", { name: "Find a tab…" });
  await expect(search).toBeFocused();
  await search.fill("tabstops");
  const item = page.getByRole("menuitem", { name: /tabstops/ });
  await expect(item).toBeVisible();
  await search.press("ArrowDown");
  await expect(item).toBeFocused();
  await item.press("Enter");
  await expect(page.locator(".cm-content:visible")).toContainText("Tab stops");
});

test("every workspace layout respects Paper and Cards on this device", async ({ page }) => {
  await appearance(page);
  await page.getByTestId("settings-advanced").locator(":scope > summary").press("Enter");
  const shape = page.locator('[id="ui.shape"]');
  const choices = page.getByRole("group", { name: "Workspace layout" });
  const panel = page.locator(".dv-groupview.document-group").first();
  for (const name of ["Kandinsky", "Notion", "Obsidian", "Folio"]) {
    await choices.getByRole("radio", { name, exact: true }).check();
    await shape.getByRole("radio", { name: /cards/i }).click();
    await expect(page.locator(".shell .dock")).toHaveCSS("left", "6px");
    await expect(panel).toHaveCSS("border-top-width", "1px");
    await expect(panel).not.toHaveCSS("border-top-left-radius", "0px");
    await shape.getByRole("radio", { name: /paper/i }).click();
    await expect(page.locator(".shell .dock")).toHaveCSS("left", "0px");
    await expect(panel).toHaveCSS("border-top-width", "0px");
    await expect(panel).toHaveCSS("border-top-left-radius", "0px");
  }
  const search = page.getByRole("textbox", { name: "Search settings" });
  await search.fill("ui.side_panel");
  await expect(page.locator('[data-path="ui.side_panel"]')).toHaveCount(0);
  await search.fill("rounded pane");
  await expect(shape).toBeVisible();
});

test("community themes use the same installed choices in Appearance and search", async ({ page }) => {
  await page.route("**/api/obsidian-themes", route => route.fulfill({ json: [
    { id: "ink", name: "Ink sample", valid: true },
    { id: "invalid", name: "Broken", valid: false, error: "Missing theme file" },
  ] }));
  await appearance(page);
  await page.getByTestId("settings-advanced").locator(":scope > summary").press("Enter");
  const picker = page.locator('select[id="ui.obsidian_theme"]');
  await expect(picker.locator("option")).toHaveText(["Workspace palette", "Ink sample", "Broken — Missing theme file"]);
  await expect(picker.locator("option").last()).toBeDisabled();
  await page.getByRole("textbox", { name: "Search settings" }).fill("obsidian community theme");
  await expect(page.locator(".hit").locator(picker)).toBeVisible();
  await expect(page.locator('input[id="ui.obsidian_theme"]')).toHaveCount(0);
});
