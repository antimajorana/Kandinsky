import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test, expect } from "@playwright/test";
import { WS } from "../playwright.config";
import { openFile, openPalette } from "./open";

test("Recent tabs switches to open apps and reopens the right file by keyboard", async ({ page }) => {
  const tmp = mkdtempSync(join(WS, "recent-tabs-"));
  try {
    for (const dir of ["left", "right"]) {
      mkdirSync(join(tmp, dir));
      writeFileSync(join(tmp, dir, "same-tab.md"), `# ${dir} tab content\n`);
    }
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    const palette = page.getByTestId("palette");
    for (const dir of ["left", "right"]) {
      const folder = `${basename(tmp)}/${dir}`;
      await openPalette(page);
      await page.keyboard.type(`${folder}/same-tab.md`);
      await palette.locator(".item", { hasText: folder }).click();
      await expect(page.locator(".cm-content")).toContainText(`${dir} tab content`);
    }

    const trigger = page.getByTestId("recent-tabs");
    const menu = page.getByRole("menu", { name: "Recent tabs" });
    const rightPath = `${basename(tmp)}/right/same-tab.md`;
    const leftPath = `${basename(tmp)}/left/same-tab.md`;
    const row = (path: string) => menu.getByRole("menuitem", { name: `same-tab ${path}`, exact: true });
    const rightTab = page.locator(`.dv-tab .kandinsky-tab[title="${rightPath}"]`);
    await expect(page.getByRole("tab", { name: "same-tab, left", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "same-tab, right", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "same-tab, right", exact: true })).toHaveAttribute("aria-keyshortcuts", /Delete/);
    await expect(rightTab.locator("button")).toHaveCount(0);

    await trigger.press("Enter");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(row(leftPath)).toBeVisible();
    await expect(row(rightPath)).toBeVisible();
    await menu.getByRole("menuitem", { name: /^(Home|Today)$/ }).click();
    await expect(menu).toHaveCount(0);
    await expect(page.getByText("Finish the GW notes.")).toBeVisible();

    await rightTab.hover();
    await rightTab.locator(".kandinsky-tab-close").click();
    await expect(rightTab).toHaveCount(0);
    await trigger.press("Enter");
    await expect(menu.getByText("Recently closed", { exact: true })).toBeVisible();
    await page.keyboard.press("End");
    await expect(row(rightPath)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator(".cm-content")).toContainText("right tab content");
    await expect(rightTab).toBeVisible();

    await page.keyboard.press("Control+Shift+a");
    await expect(menu).toBeVisible();
    await expect(row(rightPath)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("a new visit after Back keeps the closed file in Recent tabs", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, "hubbard.md");
  await openFile(page, "aids.md");
  await page.locator(".kandinsky-pane-topbar:visible").getByRole("button", { name: "Go back" }).click();
  const aids = page.locator(".document-group").getByRole("tab", { name: "aids", exact: true });
  await expect(aids).toHaveCount(0);
  await openFile(page, "journal.md");
  await page.getByTestId("recent-tabs").click();
  await page.getByRole("menuitem", { name: "aids", exact: true }).click();
  await expect(aids).toHaveAttribute("aria-selected", "true");
});

test("hidden files with matching names keep their extensions and can reopen", async ({ page }) => {
  const tmp = mkdtempSync(join(WS, ".recent-tabs-"));
  try {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    for (const suffix of ["md", "txt"]) {
      const name = `report.${suffix}`;
      writeFileSync(join(tmp, name), `Report from ${name}\n`);
      await page.evaluate(path => (window as any).__kandinsky.open(path), `${basename(tmp)}/${name}`);
      await expect(page.locator(".cm-content:visible")).toContainText(`Report from ${name}`);
    }
    const markdown = page.getByRole("tab", { name: "report, report.md", exact: true });
    await expect(page.getByRole("tab", { name: "report, report.txt", exact: true })).toBeVisible();
    await markdown.click({ button: "middle" });
    await expect(markdown).toHaveCount(0);
    await page.getByTestId("recent-tabs").click();
    await page.getByRole("menuitem", { name: /report\.md$/ }).click();
    await expect(page.locator(".cm-content:visible")).toContainText("Report from report.md");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("the editor header’s plus opens the New picker", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.locator(".kandinsky-group-actions").getByRole("button", { name: "Choose what to create", exact: true }).click();
  await expect(page.getByTestId("palette").getByPlaceholder("New…")).toBeVisible();
});
