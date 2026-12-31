import { expect, test } from "@playwright/test";
import { reconcileBase } from "../src/lib/base-refresh";
import type { BaseResult } from "../src/lib/gen/BaseResult";
import { openFile } from "./open";

const headers = { "x-kandinsky": "1" };
const path = "db/refresh-orders.base";
test.afterEach(async ({ request }) => {
  for (const file of [path, "db/orders-refresh"]) await request.post(`/api/fs/trash?path=${encodeURIComponent(file)}`, { headers });
});

test("a pane loads only the selected view and refreshes sorted rows and totals after an edit", async ({ page, request }) => {
  const write = async (path: string, text: string) => {
    expect((await request.put("/api/file", { headers, data: { path, text } })).ok()).toBe(true);
  };
  const read = async (active?: string): Promise<BaseResult> => {
    const params: Record<string, string> = active === undefined ? { path } : { path, active };
    const response = await request.get("/api/base", { headers, params });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  await write(path, `filters: 'file.inFolder("db/orders-refresh")'
formulas:
  total: price * 2
views:
  - name: Orders
    order: [file.name, price, formula.total]
    sort:
      - {property: formula.total, direction: DESC}
    summaries: {note.price: Sum}
  - name: Large orders
    filters: 'formula.total > 5'
    order: [file.name, formula.total]
`);
  const apple = "db/orders-refresh/apple.md";
  const pear = "db/orders-refresh/pear.md";
  await write(apple, "---\nprice: 1\n---\n");
  await write(pear, "---\nprice: 3\n---\n");
  const all = await read();
  expect(all.views.map(v => v.rows.length)).toEqual([2, 1]);
  const initial = await read("Orders");
  expect(initial.views[0]).toEqual(all.views[0]);
  expect(initial.views[1].rows).toHaveLength(0);
  expect(initial.views[1].count).toBe(1);
  expect(reconcileBase(initial, structuredClone(initial))).toBe(initial);
  await page.goto("/");
  await openFile(page, "refresh-orders.base");
  const pane = page.locator(".base-pane");
  const row = (name: string) => pane.locator("tbody tr", { hasText: name });
  await expect(pane.locator("tbody tr").first()).toContainText("pear");
  await row("apple").locator("td").nth(1).click();
  await pane.locator(".cell-edit").fill("4");
  await pane.locator(".cell-edit").press("Enter");
  await expect(pane.locator("tbody tr").first()).toContainText("apple");
  await expect(row("apple").locator("td").nth(2)).toContainText("8");
  await expect(pane.getByRole("button", { name: "Summary of Price" })).toContainText("7");
  const fresh = await read("Orders");
  const next = reconcileBase(initial, structuredClone(fresh));
  expect(next).toEqual(fresh);
  expect(next.views[0].rows[1]).toBe(initial.views[0].rows[0]);
  expect(next.views[0].rows[0]).not.toBe(initial.views[0].rows[1]);
  expect(next.views[1].count).toBe(2);
  await pane.locator(".view-switch").click();
  await page.getByRole("menuitem", { name: /^Large orders/ }).click();
  await expect(pane.locator(".view-switch")).toHaveText("Large orders");
  await expect(pane.locator("tbody tr")).toHaveCount(2);
  await expect(row("apple").locator("td").nth(1)).toContainText("8");
});

test("a slow view edit preserves a newer explicit view selection", async ({ page, request }) => {
  const write = await request.put("/api/file", { headers, data: { path, text: `filters: 'file.inFolder("db/orders-refresh")'
views:
  - name: Orders
    order: [file.name]
  - name: Large orders
    order: [file.name]
` } });
  expect(write.ok()).toBe(true);

  let release!: () => void;
  const saved = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/base/view", async route => {
    await saved;
    await route.continue();
  });
  try {
    await page.goto("/");
    await openFile(page, "refresh-orders.base");
    const viewSwitch = page.locator(".base-pane .view-switch");
    await expect(viewSwitch).toHaveText("Orders");
    await viewSwitch.click();
    const editing = page.waitForRequest(r => new URL(r.url()).pathname === "/api/base/view");
    await page.getByRole("menuitem", { name: "Duplicate view" }).click();
    await editing;

    await viewSwitch.click();
    await page.getByRole("menuitem", { name: /^Large orders/ }).click();
    await expect(viewSwitch).toHaveText("Large orders");
    const refreshing = page.waitForRequest(r => {
      const url = new URL(r.url());
      return url.pathname === "/api/base" && url.searchParams.get("path") === path;
    });
    release();
    expect(new URL((await refreshing).url()).searchParams.get("active")).toBe("Large orders");
    await expect.poll(async () => {
      await viewSwitch.click();
      const copied = await page.getByRole("menuitem", { name: /^Orders copy/ }).isVisible();
      await page.keyboard.press("Escape");
      return copied;
    }).toBe(true);
    await expect(viewSwitch).toHaveText("Large orders");
  } finally { release(); }
});
