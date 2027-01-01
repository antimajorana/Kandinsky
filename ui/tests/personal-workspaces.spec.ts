import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

const headers = { "x-kandinsky": "1" };
const index = ".kandinsky/workspaces.json";
const layout = (name: string) => `.kandinsky/workspaces/${name}.json`;
const chooser = (page: Page) => page.getByRole("dialog", {name: "Workspaces"});
const nameField = (page: Page) => chooser(page).getByRole("textbox", {name: "Workspace name"});
const action = (page: Page, name: string) => chooser(page).getByRole("button", {name, exact: true});

async function read(request: APIRequestContext, path: string): Promise<string | null> {
  const has = await request.get("/api/exists", {headers, params: {path}});
  if (!(await has.json())) return null;
  const response = await request.get("/api/file", {headers, params: {path}});
  expect(response.ok()).toBe(true);
  return (await response.json()).text;
}

async function write(request: APIRequestContext, path: string, text: string) {
  const response = await request.put("/api/file", {headers, data: {path, text}});
  expect(response.ok()).toBe(true);
}

const created = new Set<string>();
let previous: string | null;
test.beforeEach(async ({request, page}) => {
  previous = await read(request, index);
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
});
test.afterEach(async ({request, page}) => {
  await page.close();
  for (const path of created) await request.post("/api/fs/trash", {headers, params: {path}});
  created.clear();
  if (previous === null) await request.post("/api/fs/trash", {headers, params: {path:index}});
  else await write(request, index, previous);
});

async function create(page: Page, custom?: string) {
  await page.getByTestId("workspaces-menu").click();
  const field = nameField(page), button = action(page, "New workspace");
  await expect(field.or(button)).toBeVisible();
  if (await button.isVisible()) await button.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(/^Workspace \d+$/);
  if (custom) await field.fill(custom);
  const name = await field.inputValue();
  created.add(layout(name));
  await field.press("Enter");
  await expect(chooser(page)).toBeHidden();
  return name;
}

test("a workspace saves with Enter, uses only personal choices and protects existing names", async ({page,request}) => {
  const saved = await create(page);
  const text = await read(request, layout(saved));
  expect(JSON.parse(text!).name).toBe(saved);
  await page.keyboard.press("Control+Alt+w");
  await expect(action(page, saved)).toHaveAttribute("aria-current", "true");
  await expect(chooser(page)).not.toContainText(/Research Quad|Derivation Studio|Focus Sheet/);
  await action(page, "New workspace").click();
  const field = nameField(page);
  await expect(field).not.toHaveValue(saved);
  await field.fill(saved.toUpperCase());
  await expect(chooser(page).getByRole("alert")).toContainText("already in use");
  await expect(action(page, "Save workspace")).toBeDisabled();
  await field.press("Escape");
  await expect(action(page, saved)).toBeVisible();
  expect(await read(request, layout(saved))).toBe(text);
  await page.keyboard.press("Escape");
  await expect(chooser(page)).toBeHidden();
  await page.keyboard.press("F1");
  const palette = page.getByTestId("palette");
  await palette.getByRole("textbox").fill("Workspace:");
  await expect(palette).toContainText("Workspace: Save current layout");
  await expect(palette).not.toContainText(/Research Quad|Derivation Studio|Focus Sheet/);
});

test("rename and delete keep a user's layout recoverable even when it shares an old preset name", async ({page,request}) => {
  const old = await create(page, "Desk layout");
  const name = "Focus Sheet";
  created.add(layout(name));
  await page.getByTestId("workspaces-menu").click();
  await action(page, "Options for " + old).click();
  await page.getByRole("menuitem", {name:"Rename…"}).click();
  await nameField(page).fill(name);
  await action(page, "Rename").click();
  await expect(chooser(page)).toBeHidden();
  expect(await read(request, layout(old))).toBeNull();
  const before = await read(request, layout(name));
  expect(JSON.parse(before!).name).toBe(name);

  await page.getByTestId("workspaces-menu").click();
  await action(page, "Options for " + name).click();
  await page.getByRole("menuitem", {name:"Delete…"}).click();
  const prompt = page.getByRole("dialog", {name:`Delete “${name}”?`});
  await expect(prompt.getByRole("button", {name:"Cancel"})).toBeFocused();
  await prompt.getByRole("button", {name:"Delete"}).click();
  await expect(chooser(page)).toBeHidden();
  expect(await read(request, layout(name))).toBeNull();
  await page.locator(".toast").filter({hasText: "Deleted workspace"}).getByRole("button", {name:"Undo"}).click();
  await expect(page.locator(".toast").filter({hasText: `Workspace “${name}” restored`})).toBeVisible();
  expect(await read(request, layout(name))).toBe(before);
});

test("updating a workspace refuses a competing edit and never reports success", async ({page,request}) => {
  const name = await create(page, "Writing desk");
  const path = layout(name);
  const changed = JSON.stringify({...JSON.parse((await read(request, path))!), updatedAt:"2026-01-01T00:00:00Z"});
  await page.route("**/api/file", async route => {
    const req = route.request();
    if (req.method() === "PUT" && req.postDataJSON().path === path) {
      expect(req.headers()["if-match"]).toMatch(/^"file-/);
      await write(request, path, changed);
    }
    await route.continue();
  });
  await page.getByTestId("workspaces-menu").click();
  await action(page, "Options for " + name).click();
  await page.getByRole("menuitem", {name:"Update from current layout…"}).click();
  await page.getByRole("dialog", {name:`Update “${name}”?`}).getByRole("button", {name:"Update"}).click();
  await expect(chooser(page).getByRole("alert")).toBeVisible();
  await expect(page.locator(".toast").filter({hasText: `Workspace “${name}” updated`})).toHaveCount(0);
  expect(await read(request, path)).toBe(changed);
});

for (const command of ["Update", "Delete", "Rename"]) {
  test(`${command} protects a change made while the question is open`, async ({page, request}) => {
    const name = await create(page, "Shared desk");
    const path = layout(name), destination = "Another desk";
    created.add(layout(destination));
    const originalIndex = await read(request, index);
    const changed = JSON.stringify({...JSON.parse((await read(request, path))!), updatedAt: "2026-02-01T00:00:00Z"});
    await page.getByTestId("workspaces-menu").click();
    await action(page, "Options for " + name).click();
    await page.getByRole("menuitem", {name: command === "Update" ? "Update from current layout…" : command + "…"}).click();
    if (command === "Rename") await nameField(page).fill(destination);
    const prompt = command === "Rename" ? chooser(page) : page.getByRole("dialog", {name: `${command} “${name}”?`});
    const confirm = prompt.getByRole("button", {name: command, exact: true});
    await expect(confirm).toBeVisible();
    await write(request, path, changed);
    await confirm.click();
    await expect(chooser(page).getByRole("alert")).toBeVisible();
    expect(await read(request, path)).toBe(changed);
    expect(await read(request, layout(destination))).toBeNull();
    expect(await read(request, index)).toBe(originalIndex);
  });
}

test("a failed index write during rename restores the old file without leaving a duplicate", async ({page, request}) => {
  const name = await create(page, "Original desk"), destination = "Renamed desk";
  created.add(layout(destination));
  const originalIndex = await read(request, index), original = await read(request, layout(name));
  await page.getByTestId("workspaces-menu").click();
  await action(page, "Options for " + name).click();
  await page.getByRole("menuitem", {name: "Rename…"}).click();
  await nameField(page).fill(destination);
  await page.route("**/api/file", async route => {
    const req = route.request();
    if (req.method() === "PUT" && req.postDataJSON().path === index)
      return route.fulfill({status: 500, json: {error: "Index unavailable"}});
    await route.continue();
  });
  await action(page, "Rename").click();
  await expect(chooser(page).getByRole("alert")).toContainText("Index unavailable");
  expect(await read(request, layout(name))).toBe(original);
  expect(await read(request, layout(destination))).toBeNull();
  expect(await read(request, index)).toBe(originalIndex);
});

test("a damaged index keeps individual workspaces available without overwriting the index", async ({page,request}) => {
  const name = await create(page, "Independent layout");
  const damaged = '{"workspaces":';
  await write(request, index, damaged);
  await page.getByTestId("workspaces-menu").click();
  await expect(chooser(page).getByRole("alert")).toContainText("workspace index");
  await action(page, name).click();
  await expect(chooser(page)).toBeHidden();
  await expect(page.locator(".toast").filter({hasText: `Opened “${name}”`})).toBeVisible();
  expect(await read(request, index)).toBe(damaged);
});
