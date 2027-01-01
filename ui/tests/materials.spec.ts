import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

const headers = { "x-kandinsky": "1" };
const dir = "Spectrum study";
const notebook = "research/notebooks/Resonance.md";
const first = dir + "/A/signal.csv";
const second = dir + "/B/signal.csv";
const csv = "Time,Signal\n0,1.4\n1,1.6\n2,3.8\n3,2.4\n4,2.1\n5,1.4\n";

async function put(request: APIRequestContext, path: string, text: string) {
  expect((await request.put("/api/file", { headers, data: { path, text } })).ok()).toBe(true);
}
async function read(request: APIRequestContext, path: string): Promise<string> {
  const res = await request.get("/api/file", { headers, params: { path } });
  expect(res.ok()).toBe(true);
  return (await res.json()).text;
}
async function study(page: Page, request: APIRequestContext) {
  await put(request, first, csv);
  await put(request, second, csv.replace("3.8", "2.7"));
  await put(request, dir + "/Protocol.md", "---\nstatus: Done\n---\n# Protocol\n\nCompare the peak heights.\n");
  await put(request, dir + "/Results.md", "---\nstatus: Review\n---\nSee [[" + first + "|first run]].\n");
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.evaluate(p => (window as any).__kandinsky.open(p), dir + "/Protocol.md");
  await page.locator(".editor-pane:visible").getByRole("button", { name: `Show ${dir} in the explorer`, exact: true }).click();
  await page.locator(".explorer:visible").getByRole("button", { name: "Folder actions" }).click();
  await page.getByRole("menuitem", { name: "View as Base" }).click();
  const pane = page.locator(".materials:visible");
  await expect(pane.locator(".entry")).toHaveCount(4);
  await expect(pane.getByRole("complementary", { name: "File details" })).toHaveCount(0);
  await pane.getByTitle(first, { exact: true }).click();
  await expect(pane.getByRole("table", { name: "Data preview" })).toContainText("3.8");
  return pane;
}

test.afterEach(async ({ request }) => {
  for (const path of [dir, notebook]) await request.post("/api/fs/trash", { headers, params: { path } });
});

test("folder, inspector, comparison and saved Base all refer to the same files", async ({ page, request }, info) => {
  const pane = await study(page, request);
  const details = pane.locator("aside");
  await expect(details).toContainText("Results.md");
  const companion = first + ".md";
  expect((await request.get("/api/file", { headers, params: { path: companion } })).status()).toBe(404);
  await pane.getByRole("button", { name: "Collection actions" }).click();
  await page.getByRole("menuitem", { name: "Show files" }).click();
  await expect(pane.locator(".entry[aria-pressed=true]")).toHaveAttribute("title", first);
  await pane.getByRole("button", { name: "Collection actions" }).click();
  await page.getByRole("menuitem", { name: "Show Base columns" }).click();
  await details.getByLabel("Status", { exact: true }).selectOption("Reviewed");
  await expect(pane.getByTitle(first, { exact: true })).toContainText("Reviewed");
  await details.getByRole("button", { name: "Link source" }).click();
  await details.getByRole("combobox", { name: "Search files" }).fill("Protocol");
  await details.getByRole("option", { name: /Spectrum study\/Protocol.md/ }).click();
  await expect(details.locator(".reference", { hasText: "Protocol.md" })).toBeVisible();
  expect(await read(request, companion)).toContain("[[Spectrum study/Protocol.md]]");
  expect(await read(request, first)).toBe(csv);
  await pane.getByRole("button", { name: "Dismiss undo" }).click();
  await page.screenshot({ path: info.outputPath("collection.png") });
  await pane.getByRole("button", { name: "Collection actions" }).click();
  await page.getByRole("menuitem", { name: "Compare files" }).click();
  await expect(pane.getByRole("img", { name: /Overlay of/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath("comparison.png") });
  await pane.getByRole("button", { name: "Close", exact: true }).click();
  await pane.getByRole("button", { name: "Save as Base" }).click();
  await pane.getByRole("button", { name: "Save", exact: true }).click();
  const base = page.locator(".base-pane:visible");
  await expect(base.getByRole("button", { name: "View options" })).toBeVisible();
  await expect(base.locator("tbody")).toContainText("Reviewed");
  expect(await read(request, dir + "/" + dir + ".base")).toContain("fileSource:");
  const source = base.getByLabel(/source of Spectrum study\/B\/signal.csv/i);
  await source.click();
  await source.getByRole("button", { name: /Browse files/ }).click();
  await source.getByRole("combobox", { name: "Search files" }).fill("Results");
  await source.getByRole("option", { name: /Spectrum study\/Results.md/ }).click();
  await expect(source).toContainText("Results");
  expect(await read(request, second + ".md")).toContain("[[Spectrum study/Results.md]]");
  expect(await read(request, second)).toContain("2.7");
  await put(request, dir + "/New run.md", "# New run\n");
  await expect(base.locator("tbody")).toContainText("New run");
  await base.getByRole("button", { name: "View options" }).click();
  await page.getByRole("menuitem", { name: "Base tools…" }).click();
  await page.getByRole("menuitem", { name: "Inspect files" }).click();
  await expect(base.locator(".entry")).toHaveCount(5);
  await page.setViewportSize({ width: 390, height: 800 });
  await base.locator(".entry", { hasText: "New run" }).click();
  await expect(base.locator("aside h2")).toHaveText("New run.md");
  await base.getByRole("button", { name: "Back to files" }).click();
  await expect(base.getByRole("complementary", { name: "File details" })).toHaveCount(0);
  await expect(base.locator(".entry")).toHaveCount(5);
  await expect(base.locator(".entry .record-status", { hasText: "Reviewed" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("phone.png") });
});

test("move preview protects duplicates and undo keeps the original data and backlinks", async ({ page, request }) => {
  const pane = await study(page, request);
  await pane.getByRole("button", { name: "Move…" }).click();
  const dest = pane.getByLabel("Destination folder");
  await dest.fill(dir + "/B");
  await expect(pane.getByRole("alert")).toContainText("already contains");
  await expect(pane.getByRole("button", { name: "Move file" })).toBeDisabled();
  await dest.fill(dir + "/Archive");
  const moved = dir + "/Archive/signal.csv";
  await expect(pane.locator(".sample")).toContainText(moved);
  expect(await read(request, first)).toBe(csv);
  await pane.getByRole("button", { name: "Move file" }).click();
  await expect(pane.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
  expect(await read(request, moved)).toBe(csv);
  expect(await read(request, dir + "/Results.md")).toContain(moved + "|first run");
  await pane.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(pane.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0);
  expect(await read(request, first)).toBe(csv);
  expect(await read(request, dir + "/Results.md")).toContain(first + "|first run");
  expect(await read(request, second)).toContain("2.7");
});

test("Daybook can collect a file from another folder without relocating it", async ({ page, request }) => {
  await put(request, notebook, "# Resonance\n");
  await put(request, first, csv);
  await page.goto("/");
  await page.getByTestId("nav-research").click();
  const book = page.getByTestId("daybook");
  await book.locator(".volume", { hasText: "Resonance" }).click();
  await book.getByRole("button", { name: "Project files" }).click();
  const pane = page.locator(".materials:visible");
  await pane.getByRole("button", { name: "Add file" }).click();
  await pane.getByRole("combobox", { name: "Search files" }).fill("signal.csv");
  await pane.getByRole("option", { name: /Spectrum study\/A/ }).click();
  await expect(pane.locator(".entry[aria-pressed=true]")).toHaveAttribute("title", first);
  expect(await read(request, first + ".md")).toContain("Resonance");
  await pane.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(pane.locator(".entry")).toHaveCount(1);
  expect(await read(request, first)).toBe(csv);
});
