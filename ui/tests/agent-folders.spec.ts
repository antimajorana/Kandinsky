import { expect, test, type Page } from "@playwright/test";

const headers = { "x-kandinsky": "1" };
const list = ".kandinsky/agent-folders.json";
const root = "00-folder-fixture";
const folder = root + "/Work";
const sibling = folder + "bench";
const note = folder + "/nested/Plumbing example.md";
const row = (page: Page, path: string) => page.getByRole("tree", { name: "Vault files" }).locator(`[data-path="${path}"]`);
const side = (page: Page) => page.getByTestId("sidebar");

async function appearance(page: Page) {
  await side(page).getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("textbox", { name: "Search settings" }).fill("agent folders");
  await page.locator(".hit .feat").filter({ hasText: "Hide agent plumbing" }).press("Enter");
  await expect(page.getByRole("switch", { name: "Hide agent plumbing in Explorer" })).toBeFocused();
}

test("custom agent folders are hidden per vault, with search, links and both visibility switches intact", async ({ page, request }) => {
  test.setTimeout(60_000);
  const config = (await (await request.get("/api/config", { headers })).json()).config;
  expect(await (await request.get("/api/exists", { headers, params: { path: list } })).json()).toBe(false);
  const readList = async () => JSON.parse((await (await request.get("/api/file", { headers, params: { path: list } })).json()).text);
  const toggle = side(page).locator(".plumbing-toggle");
  const eye = async () => {
    await side(page).getByRole("button", { name: "File options" }).click();
    await page.getByRole("menuitem", { name: /^(Show|Hide) hidden files$/ }).click();
  };
  try {
    expect((await request.put("/api/config", { headers, data: { ...config, developer_mode: false } })).ok()).toBe(true);
    for (const [path, text] of [[note, "# Folder fixture\n"], [sibling + "/Crosslink.md", "See [[Plumbing example]].\n"]]) {
      expect((await request.put("/api/file", { headers, data: { path, text, only_new: true } })).ok()).toBe(true);
    }
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await row(page, root).click();
    await row(page, folder).press("Shift+F10");
    await page.getByRole("menuitem", { name: "Add to agent plumbing" }).click();
    await expect(toggle).toHaveText("Agent plumbing hidden");
    await expect(row(page, folder)).toHaveCount(0);
    await expect(row(page, root)).toBeFocused();
    await expect(row(page, sibling)).toBeVisible();
    expect(await readList()).toEqual([folder]);
    await page.reload();
    await expect(toggle).toHaveText("Agent plumbing hidden");
    if (await row(page, root).getAttribute("aria-expanded") !== "true") await row(page, root).click();
    await expect(row(page, sibling)).toBeVisible();
    await expect(row(page, folder)).toHaveCount(0);
    await toggle.click();
    await expect(row(page, folder)).toBeVisible();
    await toggle.click();
    await expect(row(page, folder)).toHaveCount(0);
    await eye();
    await expect(row(page, folder)).toBeVisible();
    await expect(toggle).toHaveCount(0);
    await eye();
    await expect(row(page, folder)).toHaveCount(0);

    await page.keyboard.press("Control+p");
    const palette = page.getByTestId("palette");
    await palette.getByRole("textbox").fill("Plumbing example");
    await palette.locator(`[data-path="${note}"]`).first().click();
    await expect(page.locator(`.live-cm[data-note="${note}"]`)).toBeVisible();
    await expect(row(page, folder)).toHaveCount(0);
    const offer = page.getByRole("dialog", { name: "Show agent plumbing?" });
    await expect(offer).toHaveCount(0);
    await side(page).getByRole("button", { name: "Reveal current file" }).click();
    await expect(offer).toContainText(note);
    await page.keyboard.press("Escape");
    await expect(offer).toHaveCount(0);
    await expect(row(page, folder)).toHaveCount(0);
    await side(page).getByRole("button", { name: "File options" }).click();
    await page.getByRole("menuitem", { name: "Reveal current file" }).click();
    await offer.getByRole("button", { name: "Show agent plumbing" }).click();
    await expect(row(page, note)).toBeInViewport();
    await expect(toggle).toHaveText("Showing agent plumbing");
    await toggle.click();
    await expect(row(page, folder)).toHaveCount(0);
    await row(page, sibling).click();
    await row(page, sibling + "/Crosslink.md").click();
    await expect(page.locator(".cm-content").filter({ hasText: "Plumbing example" })).toBeVisible();
    await expect(page.locator(".cm-content .is-unresolved")).toHaveCount(0);

    await appearance(page);
    const path = page.getByLabel("Agent folder path");
    await path.fill("../outside");
    await path.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "relative to the vault" })).toBeVisible();
    await path.fill(sibling + "/");
    await path.press("Enter");
    await expect(row(page, sibling)).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("folders.png") });
    expect(await readList()).toEqual([folder, sibling]);
    await page.getByRole("button", { name: `Remove ${folder} from agent plumbing` }).click();
    await expect(row(page, folder)).toBeVisible();
    await page.getByRole("switch", { name: "Hide agent plumbing in Explorer" }).click();
    await row(page, sibling).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Remove from agent plumbing" }).click();
    await expect(page.getByRole("list", { name: "Agent folders" })).toHaveCount(0);
    expect(await readList()).toEqual([]);
  } finally {
    await request.post("/api/fs/trash", { headers, params: { path: root } });
    await request.post("/api/fs/trash", { headers, params: { path: list } });
    await request.put("/api/config", { headers, data: config });
  }
});

test("an unreadable agent folder list stays intact", async ({ page, request }) => {
  expect(await (await request.get("/api/exists", { headers, params: { path: list } })).json()).toBe(false);
  const text = JSON.stringify(["../outside"]);
  try {
    await request.put("/api/file", { headers, data: { path: list, text, only_new: true } });
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await appearance(page);
    await expect(page.getByRole("alert").filter({ hasText: list })).toBeVisible();
    const input = page.getByLabel("Agent folder path");
    await input.fill("notes");
    await input.press("Enter");
    await expect(input).toHaveJSProperty("readOnly", false);
    await expect(page.getByRole("alert").filter({ hasText: list })).toBeVisible();
    expect((await (await request.get("/api/file", { headers, params: { path: list } })).json()).text).toBe(text);
  } finally {
    await request.post("/api/fs/trash", { headers, params: { path: list } });
  }
});
