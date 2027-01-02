import { test, expect, type Page } from "@playwright/test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WS } from "../playwright.config";

// Use the desktop template itself in the disposable test vault. Folder selection and opening stay local to the test.
const welcome = readFileSync(new URL("../../crates/kandinsky-app/src/main.rs", import.meta.url), "utf8")
  .match(/const WELCOME_PAGE: &str = r#"([\s\S]*?)"#;/)![1];

test.afterEach(() => {
  for (const name of ["First steps.page", "Weekend walk.md"]) rmSync(join(WS, name), { force: true });
});

async function showWelcome(page: Page) {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.keyboard.press("Control+p");
  await page.keyboard.type("First steps");
  await page.getByTestId("palette").getByRole("button", { name: /First steps/ }).first().click();
  const block = page.getByTestId("vaults-block");
  await expect(block.getByRole("button", { name: "New vault…" })).toBeEnabled();
  return block;
}

for (const [version, text] of [
  ["current", welcome],
  ["earlier", "title: Welcome\nrows:\n  - [greeting]\n  - [{ view: vaults, title: Start with a vault }]\n"],
]) test(`the ${version} desktop welcome tour doesn't prompt new users to migrate deadlines`, async ({ page, request }, testInfo) => {
  const headers = { "x-kandinsky": "1" };
  const before = (await (await request.get("/api/config", { headers })).json()).config;
  await request.put("/api/file", { headers, data: { path: "First steps.page", text } });
  try {
    await request.put("/api/config", { headers, data: { ...before, home: "First steps.page" } });
    await page.goto("/");
    await expect(page.getByTestId("vaults-block")).toBeVisible();
    await expect(page.locator(".today-date")).toHaveCount(version === "current" ? 0 : 1);
    if (version === "current") {
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: testInfo.outputPath(`welcome-${colorScheme}.png`) });
      }
    }
    await expect(page.getByRole("button", { name: "Add the box" })).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("kandinsky-deadlines-offered:First steps.page"))).toBeNull();
    expect(readFileSync(join(WS, "First steps.page"), "utf8")).toBe(text);
  } finally {
    await request.put("/api/config", { headers, data: before });
  }
});

test("the Welcome vault explains changes, treats cancellation as a no-op and keeps the sample optional", async ({ page, request }) => {
  const headers = { "x-kandinsky": "1" };
  const result = await request.put("/api/file", { headers, data: { path: "First steps.page", text: welcome } });
  expect(result.ok()).toBe(true);
  const path = join(WS, "Weekend walk.md");
  const picked: string[] = [];
  const opened: unknown[] = [];
  await page.route("**/api/vaults/pick", (route) => {
    picked.push(route.request().postDataJSON().purpose);
    return route.fulfill({ json: {} });
  });
  await page.route("**/api/vaults/open", (route) => {
    opened.push(route.request().postDataJSON());
    return route.fulfill({ json: {} });
  });
  const block = await showWelcome(page);
  await expect(block).toContainText(".kandinsky/ and Home.page");
  const server = block.getByText("Connect to a server…");
  await expect(server).toBeHidden();
  await block.getByText("More options").click();
  await expect(server).toBeVisible();
  for (const name of ["Open a folder…", "New vault…"]) {
    await Promise.all([
      page.waitForResponse(r => r.url().endsWith("/api/vaults/pick")),
      block.getByRole("button", { name }).click(),
    ]);
  }
  expect(picked).toEqual(["open", "create"]);
  expect(opened).toEqual([]);
  expect(existsSync(path)).toBe(false);
  const tryNote = block.getByRole("button", { name: "Try a sample note" });
  await tryNote.click();
  const editor = page.locator('.live-cm[data-note*="Weekend walk"]');
  await expect(editor).toBeVisible();
  expect(readFileSync(path, "utf8")).toContain("- [ ] Pack lunch");
  await page.keyboard.press("Control+w");
  await expect(tryNote).toBeVisible();
  writeFileSync(path, "# My walk\nA different route\n");
  await tryNote.click();
  await expect(editor).toBeVisible();
  expect(readFileSync(path, "utf8")).toBe("# My walk\nA different route\n");
});
