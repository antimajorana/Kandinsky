import { test, expect } from "@playwright/test";
import { openFile } from "./open";

// docs/guides/PAGES.md: a page is arranged by hand — add, move (menu or drag), remove, undo — and every
// gesture is one write of the `.page` file, whose comments and other keys survive.
const H = { "x-kandinsky": "1" };

test("page actions keep dashboard properties typed and protect existing keys", async ({ page, request }) => {
  const path = "Metadata-test.page";
  const text = "title: Metadata-test\narchived: false\nsettings: {limit: 5}\nrows:\n  - [greeting]\n";
  const read = () => request.get("/api/file", { headers: H, params: { path } }).then(r => r.json()).then(data => data.text);
  try {
    await request.put("/api/file", { headers: H, data: { path, text } });
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await openFile(page, path);
    const pane = page.locator(".page-pane:visible").first();
    await expect(pane.getByRole("heading", { name: "Metadata-test" })).toBeVisible();
    await expect(pane.locator(".hero-actions")).toHaveCount(0);
    await pane.getByRole("button", { name: "Page actions" }).press("ArrowDown");
    await page.getByRole("menuitem", { name: "Show properties" }).click();
    const props = pane.getByRole("region", { name: "Page properties" });
    await props.getByRole("checkbox", { name: "archived: bool" }).check();
    await expect.poll(read).toContain("archived: true");
    await expect(props.getByLabel("Property settings")).toHaveValue('{"limit":5}');
    await props.getByLabel("New property key").fill("title");
    await props.getByLabel("New property value").fill("Other title");
    await props.getByRole("button", { name: "Add property" }).click();
    await expect(page.getByText("“title” is already a property")).toBeVisible();
    await props.getByLabel("New property key").fill("rows");
    await props.getByRole("button", { name: "Add property" }).click();
    await expect(page.getByText("This name is reserved for the page layout")).toBeVisible();
    const saved = await read();
    expect(saved).toContain("title: Metadata-test");
    expect(saved).toContain("greeting");
  } finally {
    await request.post("/api/fs/trash", { headers: H, params: { path } });
  }
});

test("arrange a page by hand: the file follows every gesture", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: "Arr.page", text: "# my desk: keep this comment\ntitle: Arr\nrows:\n  - [greeting]\n  - [focus]\n" } });
  const text = () => request.get("/api/file?path=Arr.page", { headers: H }).then((r) => r.json()).then((j) => j.text as string);
  await page.goto("/");
  await openFile(page, "Arr.page");
  const pagePane = page.locator(".kandinsky-pane-page");
  const pane = pagePane.locator(".page");
  await expect(pane.locator('[data-block="greeting"]')).toBeVisible();

  await pagePane.getByRole("button", { name: "Layout" }).click();
  // add: the "+" under the greeting → visual block picker → Open Tasks
  await pane.locator('[data-slot="b0.0.end"]').hover();
  await pane.locator('[data-slot="b0.0.end"] .add').click();
  await page.getByTestId("page-block-picker").getByRole("button", { name: /Open Tasks/i }).click();
  await expect.poll(text).toContain("- [greeting, tasks]");
  // the block is drawn with its list (which tasks lead depends on what other tests left; in arrange mode it takes no clicks)
  // (its head: the title, the All button that opens every task in a tab, the count)
  await expect(pane.locator('[data-block="tasks"]')).toContainText(/Open tasks\s*All\s*\d+/);

  // move with the menu (the keyboard path): tasks into a column of its own
  await pane.getByRole("button", { name: "Block menu: Open tasks" }).click();
  await page.getByRole("menuitem", { name: "Move to a new column" }).click();
  await expect.poll(text).toContain("  - columns:\n      - [greeting]\n      - [tasks]\n  - [focus]");

  // move by dragging: focus from its own row to under the greeting
  await pane.locator('[data-block="focus"] .bar').dragTo(pane.locator('[data-slot="b0.0.end"]'));
  await expect.poll(text).toContain("      - [greeting, focus]\n      - [tasks]");
  expect((await text()).match(/^  - /gm)?.length).toBe(1); // the emptied row is gone

  // remove, then undo
  await pane.getByRole("button", { name: "Block menu: Open tasks" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect.poll(text).toContain("  - [greeting, focus]");
  await pagePane.getByRole("button", { name: "Undo" }).click();
  await expect.poll(text).toContain("      - [greeting, focus]\n      - [tasks]");
  await expect(pane.locator('[data-block="tasks"]')).toBeVisible();

  // the rest of the file is untouched
  expect(await text()).toMatch(/^# my desk: keep this comment\ntitle: Arr\n/);
  await pagePane.getByRole("button", { name: "Done", exact: true }).click();
  await expect(pane.locator(".bar")).toHaveCount(0);
});

test("a block that shows a file asks which one; older shorthands still read", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: "Arr2.page", text: "title: Arr2\nrows:\n  - [{ note: FOCUS.md, title: Focus file }, { text: \"**hello** there\" }]\n" } });
  const text = () => request.get("/api/file?path=Arr2.page", { headers: H }).then((r) => r.json()).then((j) => j.text as string);
  await page.goto("/");
  await openFile(page, "Arr2.page");
  const pagePane = page.locator(".kandinsky-pane-page");
  const pane = pagePane.locator(".page");
  await expect(pane.locator('[data-block="note"]')).toContainText("Finish the GW notes.");
  await expect(pane.locator('[data-block="text"] strong')).toHaveText("hello");
  await pagePane.getByRole("button", { name: "Layout" }).click();
  await pane.locator('[data-slot="rend"]').hover();
  await pane.locator('[data-slot="rend"] .add').click();
  await page.getByTestId("page-block-picker").getByRole("button", { name: /Database/i }).click();
  await page.keyboard.type("all.base");
  await page.getByTestId("palette").getByText("all.base", { exact: false }).first().click();
  await expect.poll(text).toContain("{view: base, path: db/all.base}");
  await expect(pane.locator('[data-block="base"]')).toContainText("l1");
});
