import { test, expect } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WS } from "../playwright.config";
import { EPUB, installBooks } from "./epub-fixture";

// Regression tests for reader fixes (S15, S16, S17).
const H = { "x-kandinsky": "1" };

test("S15: opening an unclaimed .epub shows friendly viewer guidance instead of raw 415", async ({ page }) => {
  const rel = "unsup/sample.epub";
  mkdirSync(join(WS, "unsup"), { recursive: true });
  writeFileSync(join(WS, rel), EPUB);
  await page.route("**/api/plugins/available", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        {
          id: "books",
          title: "Books",
          version: "0.23.1",
          tier: "beta",
          url: "/plugins/books",
          runs_here: true,
          update: false,
          has_helper: false,
          claims: ["*.epub"],
        },
      ]),
    });
  });

  try {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await page.evaluate((p) => (window as unknown as { __kandinsky: { open(p: string): void } }).__kandinsky.open(p), rel);
    const pane = page.locator(".editor-pane").filter({ visible: true }).first();
    await expect(pane.locator(".unsupported-file")).toBeVisible();
    await expect(pane).toContainText("No viewer for .epub in this vault");
    await expect(pane).not.toContainText("415");
    await expect(pane).not.toContainText("not a UTF-8 text file");
    await expect(pane.getByRole("button", { name: /Install Books/ })).toBeVisible();
    await expect(pane.getByRole("button", { name: /Show in folder/ })).toBeVisible();
    await expect(pane.getByRole("button", { name: /Open with/ })).toBeVisible();
  } finally {
    rmSync(join(WS, "unsup"), { recursive: true, force: true });
  }
});

test("S16: installing a claiming plugin reroutes open 415 panes without duplicate Open rows", async ({ page, request }) => {
  const rel1 = "reroute/sample.epub";
  const rel2 = "reroute/second.epub";
  mkdirSync(join(WS, "reroute"), { recursive: true });
  writeFileSync(join(WS, rel1), EPUB);
  writeFileSync(join(WS, rel2), EPUB);
  try {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await page.evaluate(() => (window as unknown as { __kandinsky: { open(p: string): void } }).__kandinsky.open("notes/hubbard.md"));
    await page.evaluate((p) => (window as unknown as { __kandinsky: { open(p: string): void } }).__kandinsky.open(p), rel1);
    await expect(page.locator(".unsupported-file")).toBeVisible();
    await page.evaluate((p) => (window as unknown as { __kandinsky: { open(p: string): void } }).__kandinsky.open(p), rel2);
    await expect(page.locator(".unsupported-file")).toBeVisible();

    await request.put("/api/file", {
      headers: H,
      data: { path: ".kandinsky/plugins/epub-claimer/plugin.toml", text: 'title = "Claimer"\nclaims = ["*.epub"]\n' },
    });
    await request.put("/api/file", {
      headers: H,
      data: { path: ".kandinsky/plugins/epub-claimer/view.js", text: 'export default (host) => { host.innerHTML = "<div class=\\"claimed-ok\\">claimed</div>"; };\n' },
    });
    await expect(page.locator(".claimed-ok")).toHaveText("claimed", { timeout: 15_000 });
    await expect(page.locator(".unsupported-file")).toHaveCount(0);
    await expect(page.getByTestId("open-tabs").locator(".pane-row", { hasText: "sample" })).toHaveCount(1);
    await expect(page.getByTestId("open-tabs").locator(".pane-row", { hasText: "second" })).toHaveCount(1);
  } finally {
    rmSync(join(WS, ".kandinsky/plugins/epub-claimer"), { recursive: true, force: true });
    rmSync(join(WS, "reroute"), { recursive: true, force: true });
  }
});

test("S17: reading an EPUB outside books/ does not create a top-level books/ folder", async ({ page, request }) => {
  const pluginDir = join(WS, ".kandinsky/plugins/books");
  rmSync(join(WS, "books"), { recursive: true, force: true });
  installBooks(pluginDir);
  mkdirSync(join(WS, "refs/files"), { recursive: true });
  writeFileSync(join(WS, "refs/files/outside-book.epub"), EPUB);
  try {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await page.evaluate(() => (window as unknown as { __kandinsky: { open(p: string): void } }).__kandinsky.open("refs/files/outside-book.epub"));
    await expect(page.locator(".books .b-where")).toContainText("chapter 1", { timeout: 15_000 });
    await page.waitForTimeout(1000);
    await page.keyboard.press("Control+w");
    await page.waitForTimeout(400);

    const readingRes = await request.get("/api/file?path=books/reading.json", { headers: H });
    expect(readingRes.status()).toBe(404);
    const rootEntries = (await (await request.get("/api/tree", { headers: H })).json()) as { name: string }[];
    expect(rootEntries.map((e) => e.name)).not.toContain("books");
  } finally {
    rmSync(pluginDir, { recursive: true, force: true });
    rmSync(join(WS, "refs/files/outside-book.epub"), { force: true });
    rmSync(join(WS, "books"), { recursive: true, force: true });
  }
});
