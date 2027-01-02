import { test, expect } from "@playwright/test";
import { openFile } from "./open";

// A table over hundreds of notes draws only the rows around the view; the scrollbar is the whole table's, and the
// last row is there once scrolled to.
const H = { "x-kandinsky": "1" };

test("deep sub-items are counted and collapsed without mounting the entire chain", async ({ page }) => {
  const count = 5000;
  const path = (i: number) => `db/item-${i}.md`;
  const link = (i: number) => ({ t: "link", text: `item-${i}`, path: path(i) });
  await page.route(/\/api\/base\?/, async route => {
    const response = await route.fetch();
    const data = await response.json();
    const view = data.views[0]; // the fixture's file.name and date columns
    view.sub_items_by = view.columns[1].id;
    view.count = count;
    view.rows = Array.from({ length: count }, (_, i) => ({
      path: path(i), cells: [link(i), i ? link(i-1) : { t: "null" }], values: [null, null], edit: [null, null],
      is_list: [false, false], group: null, image: null,
    }));
    await route.fulfill({ response, json: data });
  });
  await page.goto("/?open=db%2Fall.base");
  const rows = page.locator(".base-pane tbody tr:not(.pad)");
  await expect(rows.first().locator(".tree-rollup")).toHaveText("0/4999");
  expect(await rows.count()).toBeLessThan(100);
  const toggle = rows.first().getByRole("button", { name: "Toggle sub-items" });
  await toggle.click();
  await expect(rows).toHaveCount(1);
  await toggle.click();
  await expect(rows.nth(1).locator(".tree-rollup")).toHaveText("0/4998");
});

test("a base's table draws only the rows in view, and scrolling reaches the last", async ({ page, request }) => {
  const N = 400;
  const names = Array.from({ length: N }, (_, i) => `n${String(i).padStart(3, "0")}`);
  for (let i = 0; i < N; i += 50) {
    await Promise.all(names.slice(i, i + 50).map((n, j) => request.put("/api/file", { headers: H, data: { path: `db/many/${n}.md`, text: `---\nk: ${i + j}\n---\n` } })));
  }
  await request.put("/api/file", { headers: H, data: { path: "db/many.base", text: 'filters:\n  and:\n    - file.inFolder("db/many")\nviews:\n  - type: table\n    name: Many\n    order: [file.name, k]\n    sort:\n      - property: file.name\n        direction: ASC\n' } });

  await page.goto("/");
  await openFile(page, "many.base");
  const pane = page.locator(".base-pane");
  await expect(pane.locator("tbody tr:not(.pad)").first()).toContainText("n000");

  const drawn = await pane.locator("tbody tr:not(.pad)").count();
  expect(drawn).toBeLessThan(N / 2);
  // the padding stands for the rows not drawn: the table is as tall as all of them
  const scroll = pane.locator(".scroll");
  const tall = await scroll.evaluate((el) => el.scrollHeight);
  expect(tall).toBeGreaterThan(N * 30);

  await expect(pane.getByRole("grid")).toHaveAttribute("aria-rowcount", String(N + 2));
  const first = pane.locator('tbody tr[aria-rowindex="2"]').getByRole("gridcell").first();
  // The trailing spacer under “Add column” also has an implicit gridcell role.
  const end = pane.locator(`tbody tr[aria-rowindex="${N + 1}"]`).getByRole("gridcell").nth(1);
  await first.press("Control+End");
  await expect(end).toBeFocused();
  await expect(end).toBeInViewport();
  await expect(end).toHaveText("399");
  await page.keyboard.press("Control+Home");
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport();

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await pane.locator(".cell-edit").fill("999");
  await scroll.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(pane.locator("tbody tr").filter({ hasText: "n399" })).toBeVisible();
  await expect(pane.locator("tbody tr").filter({ hasText: "n000" })).toHaveCount(0);
  await expect.poll(async () => {
    const note = await request.get("/api/file", { headers: H, params: { path: "db/many/n000.md" } });
    return (await note.json()).text;
  }).toMatch(/k: ['"]?999/);
  await scroll.evaluate(el => { el.scrollTop = 0; });
  await expect(first).toBeVisible();
  await expect(pane.locator(".cell-edit")).toHaveCount(0);
});
