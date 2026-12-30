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
