import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const storage = "kandinsky.custom-themes.v1";
const deviceStorage = "kandinsky.device-look.v1";
const preset = {
  format: "kandinsky-theme", version: 1, name: "Evening", layout: "obsidian", mode: "system",
  palette: "ink", night: "graphite", accent: "#ffffff", shape: "cards", compact: true,
};

async function appearance(page: Page) {
  await page.emulateMedia({ colorScheme:"light", reducedMotion:"reduce" });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.keyboard.press("Meta+,");
  await page.getByRole("navigation", { name: "Settings pages" }).getByRole("button", { name: "Appearance" }).click();
  const open = page.getByRole("button", { name:"My themes" });
  await open.click();
  const dialog = page.getByRole("dialog", { name:"My themes" });
  await expect(dialog).toBeVisible();
  const upload = (record: unknown) => dialog.locator('input[type="file"]').setInputFiles({
    name:"theme.json", mimeType:"application/json", buffer:Buffer.from(JSON.stringify(record)),
  });
  return { dialog, open, upload, root: page.locator("html") };
}

test("a custom theme previews, exports and cancels without changing the vault or the desktop", async ({page}) => {
  const { dialog, open, root } = await appearance(page);
  const original = await root.getAttribute("data-workspace-theme");
  await dialog.getByLabel("Theme name").fill(preset.name);
  await dialog.getByLabel("Layout").selectOption(preset.layout);
  await dialog.getByLabel("Mode").selectOption(preset.mode);
  await dialog.getByRole("combobox", {name:"Palette",exact:true}).selectOption(preset.palette);
  await dialog.getByLabel("Night palette").selectOption(preset.night);
  await dialog.getByLabel("Accent hex").fill(preset.accent);
  await dialog.getByLabel("Pane style").selectOption(preset.shape);
  await dialog.getByLabel("Compact navigation").check();
  await expect(dialog.locator(".mock")).toHaveAttribute("data-layout",preset.layout);
  await expect(dialog.locator(".mock")).toHaveAttribute("data-palette",preset.palette);
  const pending = page.waitForEvent("download");
  await dialog.getByRole("button", {name:"Export"}).click();
  const file = await pending;
  expect(JSON.parse(await readFile(await file.path(), "utf8"))).toEqual(preset);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  expect(await root.getAttribute("data-workspace-theme")).toBe(original);
  expect(await page.evaluate(k => localStorage.getItem(k),storage)).toBeNull();
});

test("saved themes follow system colours, survive reload and can be undone or deleted separately", async ({page}) => {
  const writes: string[] = [];
  page.on("request", r => { if (r.method() === "PUT" && r.url().endsWith("/api/config")) writes.push(r.url()); });
  const { dialog, open, root, upload } = await appearance(page);
  const original = await root.getAttribute("data-workspace-theme");
  await upload({...preset, accent:"#175e79"});
  await expect(dialog.getByRole("status")).toContainText("preview");
  const accent = (el: HTMLElement | SVGElement) => el.style.getPropertyValue("--accent").trim();
  await expect.poll(() => dialog.locator(".mock").evaluate(accent)).toBe("#175e79");
  await expect(dialog.getByLabel("Theme name")).toHaveValue("Evening");
  expect(await root.getAttribute("data-workspace-theme")).toBe(original);
  await expect(dialog.getByRole("button", {name:"Save and apply"})).toBeDisabled();
  await dialog.getByLabel("Apply theme to").selectOption("device");
  await dialog.getByRole("button", {name:"Save and apply"}).click();
  await expect(root).toHaveAttribute("data-workspace-theme","obsidian");
  await expect(root).toHaveClass(/compact-navigation/);
  await expect(root).toHaveAttribute("data-palette","ink");
  await expect.poll(() => root.evaluate(accent)).toBe("#175e79");
  await page.locator(".toast").filter({hasText:"Applied Evening"}).getByRole("button", {name:"Undo"}).click();
  await expect(root).toHaveAttribute("data-workspace-theme", original!);
  await open.click();
  await dialog.getByLabel("Saved themes").selectOption({label:"Evening"});
  await expect(dialog.getByRole("option", {name:"This vault’s colours"})).toBeEnabled();
  await dialog.getByLabel("Apply theme to").selectOption("device");
  await dialog.getByRole("button", {name:"Apply",exact:true}).click();
  await page.emulateMedia({ colorScheme:"dark", reducedMotion:"reduce" });
  await expect(root).toHaveAttribute("data-palette","graphite");
  const night = await root.evaluate(accent);
  expect(night).toMatch(/^#[a-f0-9]{6}$/i);
  expect(["#175e79","#000000","#ffffff"]).not.toContain(night);
  await page.reload();
  await expect(root).toHaveAttribute("data-workspace-theme","obsidian");
  await expect(root).toHaveAttribute("data-palette","graphite");
  await expect.poll(() => root.evaluate(accent)).toBe(night);
  await expect(page.getByTestId("sidebar")).toBeVisible();
  if (!await open.isVisible()) {
    await page.keyboard.press("Meta+,");
    await page.getByRole("navigation", { name: "Settings pages" }).getByRole("button", { name: "Appearance" }).click();
  }
  await open.click();
  await dialog.getByLabel("Saved themes").selectOption({label:"Evening"});
  await expect(dialog.getByRole("option", {name:"This vault’s colours"})).toHaveJSProperty("disabled", true);
  await dialog.getByRole("button",{name:"Delete…"}).click();
  await dialog.getByRole("button",{name:"Delete theme"}).click();
  await expect(dialog.getByRole("status")).toContainText("Removed");
  expect(await page.evaluate(k => localStorage.getItem(k),storage)).toBe("[]");
  await expect(root).toHaveAttribute("data-workspace-theme","obsidian");
  expect(writes).toEqual([]);
});

test("imports reject executable, malformed and oversized settings and never overwrite a namesake", async ({page}) => {
  await page.addInitScript(({key, theme}) => localStorage.setItem(key,JSON.stringify([theme])), {key:storage, theme:preset});
  const {dialog, upload} = await appearance(page);
  for (const bad of [{css:"body {}"}, {version:2}, {accent:"url(example.org)"}, {palette:"constructor"}, {compact:"true"}, {name:"x".repeat(4096)}]) {
    await upload({...preset,...bad});
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(dialog.getByLabel("Theme name")).toHaveValue("");
  }
  await upload({...preset, mode:"light"});
  await expect(dialog.getByRole("status")).toContainText("already");
  await dialog.getByLabel("Apply theme to").selectOption("device");
  await dialog.getByRole("button",{name:"Save and apply"}).click();
  await expect(dialog.getByRole("alert")).toContainText("different name");
  expect(await page.evaluate(k => localStorage.getItem(k),storage)).toBe(JSON.stringify([preset]));
});

test("a vault-scoped theme applies only its colours and offers Undo on a narrow screen", async ({page, request}) => {
  const headers = { "x-kandinsky": "1" };
  const readConfig = async () => (await (await request.get("/api/config", { headers })).json()).config;
  const before = await readConfig();
  const look = { own: false, ui: { contrast: "high", font_size: 20 } };
  await page.addInitScript(({key, value}) => localStorage.setItem(key, JSON.stringify(value)), {key:deviceStorage, value:look});
  await page.setViewportSize({width:360, height:760});
  const {dialog, open, root, upload} = await appearance(page);
  const layout = await root.getAttribute("data-workspace-theme");
  const shape = await root.getAttribute("data-shape");
  try {
    await upload({...preset, accent:"#175e79"});
    await expect(dialog.getByLabel("Theme name")).toHaveValue("Evening");
    await dialog.getByLabel("Apply theme to").selectOption("vault");
    await expect(dialog.locator(".mock")).toHaveAttribute("data-layout", layout!);
    expect(await dialog.locator("form").evaluate(form => form.scrollWidth <= form.clientWidth)).toBe(true);
    await dialog.getByRole("button", {name:"Save and apply"}).click();
    await expect(root).toHaveAttribute("data-palette", "ink");
    await expect(root).toHaveAttribute("data-workspace-theme", layout!);
    await expect(root).toHaveAttribute("data-shape", shape!);
    await expect(open).toBeFocused();
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), deviceStorage)).toEqual(look);
    expect(await readConfig()).toEqual({...before, ui:{...before.ui, theme:"system", palette:"ink", palette_dark:"graphite", accent:"#175e79"}});

    await page.locator(".toast").filter({hasText:"Applied Evening"}).getByRole("button", {name:"Undo"}).click();
    await expect.poll(readConfig).toEqual(before);
  } finally {
    await request.put("/api/config", { headers, data: before });
  }
});
