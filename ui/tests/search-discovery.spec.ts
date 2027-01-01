import { expect, test } from "@playwright/test";
import { rankNames, similarNames } from "../src/lib/search-suggestions";
import { openPalette } from "./open";

test("name ranking keeps exact files first, then titles, with one result per path", () => {
  const files = ["Journal week.md", "old/Journal.md", "now/Journal.md"];
  const aliases = [
    { path:"ref.md", title:"My Journal" },
    { path:"ref.md", title:"Journal" },
    { path:"ref.md", title:"Journal entry" },
    { path:"old/Journal.md", title:"Journal" },
  ];
  const ranked = rankNames("journal", files, aliases, ["Journal week.md", "now/Journal.md"]);
  expect(ranked.files).toEqual(["now/Journal.md", "old/Journal.md", "ref.md", "Journal week.md"]);
  expect([...ranked.titles]).toEqual([["ref.md", "Journal"]]);
  expect(rankNames("tag:journal", files, aliases, []).files).toEqual(files);
  const sameTitle = [{path:"ref.md", title:"now/Journal"}];
  expect(rankNames("now/journal", files, sameTitle, []).files[0]).toBe("now/Journal.md");
});

test("typos in a 50k-name index use a bounded, cancellable list and respect exclusions", async () => {
  const paths = new Set(Array.from({length:50_000}, (_, i) => "bulk/record-" + i + ".md"));
  const names = ["docs/memory/Bibliography.md", "Books/Bibliography.md", "Notes/Bibliography.md",
    "Reference Bibliography.md", "Summer bibliography.md", "Trip bibliography.md", "Théâtre.md"];
  names.forEach(path => paths.add(path));
  const excluded = (path: string) => path.startsWith("docs/memory/");
  const sorted = await similarNames("bibliograhpy", paths, excluded, [names[2]], () => true);
  expect(sorted).toHaveLength(4);
  expect(sorted.slice(0, 2)).toEqual([names[2], names[1]]);
  expect(sorted).not.toContain(names[0]);
  const small = new Set(names);
  const suggest = (q: string) => similarNames(q, small, excluded, [], () => true);
  expect(await suggest("bibligorapxy")).toContain(names[1]); // transposition plus substitution
  expect(await suggest("theatre")).toEqual(["Théâtre.md"]);
  expect(await suggest("sumemr")).toEqual(["Summer bibliography.md"]);
  expect(await suggest("tag:theatre")).toEqual([]);
  expect(await suggest("bib")).toEqual([]);
  let calls = 0;
  expect(await similarNames("bibliograhpy", paths, excluded, [], () => ++calls < 300)).toEqual([]);
  expect(calls).toBe(300);
});

test("quick open previews the chosen note as text, drops stale reads, and opens an existing suggestion", async ({page}) => {
  let release!: () => void;
  const paused = new Promise<void>(resolve => { release = resolve; });
  let waiting = false;
  await page.route(/\/api\/raw\?/, async route => {
    const path = new URL(route.request().url()).searchParams.get("path");
    if (route.request().headers().range !== "bytes=0-4095") return route.continue();
    if (path === "notes/hubbard.md" && !waiting) {
      waiting = true;
      await paused;
      return route.fulfill({status:206, body:"Old excerpt"}).catch(() => {});
    }
    if (path === "journal.md") {
      return route.fulfill({status:206, body:"---\ntitle: Private metadata\n---\n# Journal\n\nPlan <img src='missing'> a trip."});
    }
    return route.continue();
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").first().waitFor();
  await openPalette(page);
  const bar = page.getByTestId("palette");
  const box = bar.getByRole("textbox");
  const preview = bar.getByTestId("search-preview");
  try {
    await box.fill("hubabrd");
    await expect(bar.getByText("Similar filenames")).toBeVisible();
    await expect(bar.locator(".item.sel")).toHaveAttribute("data-path", "notes/hubbard.md");
    await expect.poll(() => waiting).toBe(true);
    await box.fill("journal");
    await expect(preview).toHaveText("Plan <img src='missing'> a trip.");
    await expect(preview.locator("img")).toHaveCount(0);
    await expect(box).toBeFocused();
  } finally { release(); }
  await expect(bar.locator(".item.sel")).toHaveAttribute("data-path", "journal.md");
  await expect(preview).not.toContainText("Old excerpt");
  await box.fill("hubabrd");
  await box.press("Enter");
  await expect(page.locator('.live-cm[data-note="notes/hubbard.md"]')).toBeVisible();
});

test("workspace search navigates suggestions by keyboard but never includes them in replacement", async ({page}) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").first().waitFor();
  await page.keyboard.press("Control+Shift+F");
  const pane = page.locator(".search-pane");
  const box = pane.getByLabel("Search", {exact:true});
  await box.fill("hubabrd");
  await expect(pane.locator(".suggestion.sel")).toHaveAttribute("data-path", "notes/hubbard.md");
  await box.press("ArrowUp");
  await expect(pane.getByTestId("search-preview")).toContainText("Energy");
  const toggle = pane.getByRole("button", {name:"Toggle replace"});
  await toggle.click();
  await expect(pane.locator(".suggestion")).toHaveCount(0);
  await expect(pane.getByTestId("search-preview")).toHaveCount(0);
  await expect(pane.getByRole("button", {name:"Replace all"})).toBeDisabled();
  await toggle.click();
  await box.press("Enter");
  await expect(page.locator('.live-cm[data-note="notes/hubbard.md"]')).toBeVisible();
});

test("word order in quick open matches workspace search", async ({page,request}) => {
  const path = "notes/Orchid Almanac.md";
  const headers = {"x-kandinsky":"1"};
  expect((await request.put("/api/file", {headers, data:{path, text:"# Orchid Almanac\n"}})).ok()).toBe(true);
  try {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").first().waitFor();
    await openPalette(page);
    const bar = page.getByTestId("palette");
    await bar.getByRole("textbox").fill("almanac orchid");
    await expect(bar.locator(".item.sel")).toHaveAttribute("data-path", path);
  } finally { await request.post("/api/fs/trash", {headers, params:{path}}); }
});
