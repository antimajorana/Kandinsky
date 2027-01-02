import { test, expect, type APIRequestContext } from "@playwright/test";

// Plugins' error paths, as the user meets them (roadmap 9.1): a manifest with a typo, a plugin that
// needs a newer Kandinsky, a main.js that throws — each listed in Settings with the reason, none loaded,
// and the others unharmed.
const H = { "x-kandinsky": "1" };
const put = (r: APIRequestContext, path: string, text: string) => r.put("/api/file", { headers: H, data: { path, text } });

test.beforeAll(async ({ request }) => {
  await put(request, ".kandinsky/plugins/typo/plugin.toml", 'title = "Typo"\ntitel = "oops"\n');
  await put(request, ".kandinsky/plugins/future/plugin.toml", 'title = "Future"\nneeds = ">=99.0"\n');
  await put(request, ".kandinsky/plugins/future/main.js", 'export function register(kandinsky) { kandinsky.shell.statusItem({ id: "x", text: "future ran" }); }\n');
  await put(request, ".kandinsky/plugins/throws/plugin.toml", 'title = "Throws"\n');
  await put(request, ".kandinsky/plugins/throws/main.js", 'export async function register(k) { k.shell.statusItem({id:"partial",text:"Incomplete startup"}); await Promise.resolve(); throw new Error("broken on purpose"); }\n');
});
test.afterAll(async ({ request }) => {
  for (const id of ["typo", "future", "throws"]) await request.post(`/api/plugins/${id}/remove`, { headers: H });
});

test("an unavailable plugin list cannot launch the vault startup script", async ({ page }) => {
  let requests = 0, init = 0;
  await page.route("**/api/plugins", route => {
    requests++;
    return route.fulfill({ status: 503, json: { error: "Plugin list unavailable" } });
  });
  await page.route("**/api/exists?*", route => {
    if (new URL(route.request().url()).searchParams.get("path") === ".kandinsky/init.js") init++;
    return route.continue();
  });
  await page.goto("/");
  await page.locator("html[data-plugins-started]").waitFor({state:"attached"});
  expect(requests).toBeGreaterThan(0);
  expect(init).toBe(0);
});

test("a broken manifest, a plugin for a newer Kandinsky and a throwing main.js are each named in Settings, and nothing of them runs", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await expect(page.locator('.status [data-cell="future:x"]'), "the plugin for a newer Kandinsky did not run").toHaveCount(0);
  await page.keyboard.press("Meta+,");
  await page.getByRole("navigation", { name: "Settings pages" }).getByRole("button", { name: /^Extensions( \d+)?$/ }).click();
  const row = (title: string) => page.locator("li", { has: page.locator("b", { hasText: new RegExp(`^${title}$`) }) });
  await expect(row("typo")).toContainText("titel");
  await expect(row("Future")).toContainText("needs Kandinsky 99.0");
  await expect(row("Throws")).toContainText("broken on purpose");
  await expect(page.locator('[data-cell="throws:partial"]')).toHaveCount(0);
  await page.getByRole("button", {name: "Check health", exact:true}).click();
  await page.getByRole("button", {name: /Needs attention \(/}).click();
  await expect(row("Future")).toBeVisible();
  await expect(row("Throws")).toBeVisible();
  // the switch of a plugin that cannot load is not offered
  await expect(page.getByRole("switch", { name: "Plugin typo" })).toBeDisabled();
});
