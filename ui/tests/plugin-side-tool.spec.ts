import { test, expect, type APIRequestContext } from "@playwright/test";
import { runCommand } from "./open";

// Plugins v4, shell hooks: `kandinsky.shell.sideTool({ id, title, icon, mount })` — a plugin's tool in
// the side panel, beside Files / Search / Outline / Git, with either document tab layout.
const H = { "x-kandinsky": "1" };
const put = (r: APIRequestContext, path: string, text: string) => r.put("/api/file", { headers: H, data: { path, text } });
const MAIN = `export function register(kandinsky) {
  kandinsky.shell.sideTool({ id: "party", title: "Party", icon: "table", mount: (host) => { host.innerHTML = '<p class="party-tool">Mira, Brok</p>'; } });
}\n`;

test.beforeAll(async ({ request }) => {
  await put(request, ".kandinsky/plugins/sidey/plugin.toml", 'title = "Sidey"\n');
  await put(request, ".kandinsky/plugins/sidey/main.js", MAIN);
});
test.afterAll(async ({ request }) => { await put(request, ".kandinsky/plugins/sidey/main.js", "export function register() {}\n"); });

test("a plugin's tool opens in the side column", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  const run = async (title: string) => { await page.keyboard.press("F1"); await page.keyboard.type(title); await page.keyboard.press("Enter"); };

  // beside the editors (the default): shown in the side column, its button lit in the column's row of tools
  await run("Side panel: Party");
  await expect(page.locator(".party-tool")).toHaveText("Mira, Brok");
  await expect(page.getByTestId("side-head").getByRole("tab", { name: "Party" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".dv-groupview").filter({ hasNot: page.locator(".party-tool") }).locator(".dv-tab", { hasText: "Party" }), "a tool is not a tab").toHaveCount(0);
});

test("an older sidebar preference keeps plugin tools and Search usable with vertical tabs", async ({ page }) => {
  await page.route("**/api/config", async route => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const data = await response.json();
    Object.assign(data.config.ui, { tabs: "vertical", side_panel: "sidebar" });
    await route.fulfill({ response, json: data });
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await runCommand(page, "Side panel: Party", "Party");
  const head = page.getByTestId("side-head");
  const tool = page.locator(".dv-groupview .party-tool");
  await expect(tool).toHaveText("Mira, Brok");
  await expect(head.getByRole("tab", { name: "Party" })).toHaveAttribute("aria-selected", "true");
  await expect(head.getByRole("button", { name: /side panel in the left bar/i })).toHaveCount(0);
  await head.getByRole("tab", { name: "Search" }).click();
  await expect(page.locator(".dv-groupview .side-pane input").first()).toBeFocused();
  await expect(tool).toBeHidden();
  await head.getByRole("tab", { name: "Party" }).click();
  await expect(tool).toBeVisible();
});
