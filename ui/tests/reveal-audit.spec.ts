import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

// Regression tests for Show in explorer / system file manager fixes (S02, S13, S14).
const H = { "x-kandinsky": "1" };

let savedConfig: Record<string, unknown> | null = null;
async function setUiConfig(request: APIRequestContext, patch: Record<string, unknown>) {
  const cfg = (await (await request.get("/api/config", { headers: H })).json()).config;
  if (!savedConfig) savedConfig = cfg;
  expect((await request.put("/api/config", { headers: H, data: { ...cfg, ui: { ...cfg.ui, ...patch } } })).ok()).toBe(true);
}
test.afterEach(async ({ request }) => {
  if (savedConfig) await request.put("/api/config", { headers: H, data: savedConfig });
  savedConfig = null;
});

async function openNote(page: Page, name: string): Promise<void> {
  await page.keyboard.press("Control+p");
  const palette = page.getByTestId("palette");
  await expect(palette.getByRole("textbox")).toBeFocused();
  await page.keyboard.type(name);
  await expect(palette.getByText(name, { exact: true }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".cm-content").filter({ hasText: `Body of ${name}` }).first()).toBeVisible();
}

test("S02: 'Show in the explorer' opens in a new split and keeps the note open under one_tab", async ({ page, request }) => {
  for (const n of ["exp-a", "exp-b"]) {
    await request.put("/api/file", { headers: H, data: { path: `notes/${n}.md`, text: `# ${n}\n\nBody of ${n}\n` } });
  }
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openNote(page, "exp-a");
  await openNote(page, "exp-b");
  const openTabs = page.getByTestId("sidebar").getByTestId("open-tabs");
  await openTabs.locator(".pane-row", { hasText: "exp-b" }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Split right" }).click();
  await expect.poll(() => page.locator(".editor-pane").filter({ visible: true }).count()).toBe(2);

  await openTabs.locator(".pane-row", { hasText: "exp-b" }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Show in the explorer" }).click();
  await expect(page.locator(".explorer").filter({ visible: true })).toHaveCount(1);
  await expect(page.locator(".cm-content", { hasText: "Body of exp-b" }).filter({ visible: true })).toHaveCount(1);
  await expect(page.locator(".cm-content", { hasText: "Body of exp-a" }).filter({ visible: true })).toHaveCount(1);

  // Calling "Show in the explorer" again when Explorer is already open still keeps both notes visible
  await openTabs.locator(".pane-row", { hasText: "exp-a" }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Show in the explorer" }).click();
  await expect(page.locator(".explorer").filter({ visible: true })).toHaveCount(1);
  await expect(page.locator(".cm-content", { hasText: "Body of exp-b" }).filter({ visible: true })).toHaveCount(1);
  await expect(page.locator(".cm-content", { hasText: "Body of exp-a" }).filter({ visible: true })).toHaveCount(1);

  // With one_tab = true, Show in the explorer still does not close the note tab
  await setUiConfig(request, { one_tab: true, tabs: "vertical" });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openNote(page, "exp-b");
  await openTabs.locator(".pane-row", { hasText: "exp-b" }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Show in the explorer" }).click();
  await expect(page.locator(".explorer").filter({ visible: true })).toHaveCount(1);
  await expect(openTabs.locator(".pane-row", { hasText: "exp-b" })).toHaveCount(1);
});

test("S13: right-clicking empty vault tree space reveals the vault root without error", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  const tree = page.locator(".tree-scroll");
  await expect(tree).toBeVisible();
  const box = (await tree.boundingBox())!;
  // Click near the bottom of the tree scroll area (empty space)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 6, { button: "right" });
  const item = page.getByRole("menuitem", { name: "Show in the system's file manager" });
  await expect(item).toBeVisible();
  const resPromise = page.waitForResponse((r) => r.url().includes("/api/fs/reveal-outside"));
  await item.click();
  expect((await resPromise).status()).toBe(204);
  await expect(page.getByText("Not shown")).toHaveCount(0);
});

test("S14: References hides system file manager on server mode", async ({ page }) => {
  await page.route("**/api/plugins/catalog-papers/helper", async (route) => {
    const body = route.request().postDataJSON() as { method?: string } | null;
    if (body?.method === "list") {
      await route.fulfill({
        json: [
          {
            key: "anderson1972more",
            kind: "journalArticle",
            title: "More Is Different",
            authors: ["P. W. Anderson"],
            year: "1972",
            venue: "Science",
            publisher: "AAAS",
            doi: "10.1126/science.177.4047.393",
            dir: "refs/papers/anderson1972more",
            pdf: "refs/papers/anderson1972more/anderson1972more.pdf",
            collections: ["Philosophy"],
            tags: ["emergent"],
            has_notes: false,
            added: "2026-10-01 10:00:00",
          },
        ],
      });
      return;
    }
    if (body?.method === "discover_zotero") {
      await route.fulfill({ json: { found: false } });
      return;
    }
    await route.continue();
  });
  await page.route("**/api/auth/me", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({ response: res, json: { ...body, server: true } });
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.getByTestId("nav-library").click();
  const lib = page.locator(".library");
  await expect(lib.locator(".row")).toHaveCount(1, { timeout: 15_000 });
  await lib.getByRole("radio", { name: "Table" }).click();
  const row = lib.locator(".zot-table tbody tr", { hasText: "More Is Different" }).first();
  await expect(row).toBeVisible();
  await row.click();
  await lib.locator(".detail").getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: "Open folder" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Show in the system's file manager" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Reveal in Explorer" })).toHaveCount(0);
});
