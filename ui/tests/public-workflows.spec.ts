import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import axe from "axe-core";
import { openFile, runCommand } from "./open";
import { localMinute } from "../src/lib/local-day";

async function home(page: Page) {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
}

async function audit(page: Page, selector: string) {
  await page.evaluate(axe.source);
  const violations = await page.evaluate(async selector => {
    const auditEngine: typeof axe = Reflect.get(window, "axe");
    const { violations } = await auditEngine.run(document.querySelector(selector)!, {
      runOnly: { type: "rule", values: [
        "aria-allowed-attr", "aria-required-attr", "aria-valid-attr-value", "aria-roles",
        "button-name", "input-button-name", "label", "select-name", "link-name", "aria-dialog-name",
        "nested-interactive", "tabindex", "duplicate-id-aria"
      ] },
    });
    return violations.map(v => [v.id, v.nodes.map(n => n.target.join(" "))]);
  }, selector);
  expect(violations).toEqual([]);
}

test("review a private bug draft and opt in to a limited diagnostic summary", async ({ page }) => {
  await home(page);
  await page.keyboard.press("Meta+,");
  await page.getByTestId("settings-nav-about").click();
  await page.getByText("Prepare a bug report").click();
  await page.getByLabel("What happened and what did you expect?").fill("A & B #1");
  await page.getByLabel("Steps to reproduce").fill("Open a folder");
  const link = page.getByRole("link", { name: "Review draft on GitHub" });
  const params = async () => new URL((await link.getAttribute("href"))!).searchParams;
  expect((await params()).get("what")).toBe("A & B #1");
  expect((await params()).has("logs")).toBe(false);
  await page.getByLabel("Include these diagnostics").check();
  await expect(page.locator(".draft pre")).toContainText("Kandinsky ");
  expect((await params()).get("logs")).toBe(await page.locator(".draft pre").textContent());
  await audit(page, ".about");
});

test("migration shows the source and destination and allows cancellation before any writes", async ({ page, request }, info) => {
  const folder = info.outputPath("My export");
  mkdirSync(folder, {recursive:true});
  writeFileSync(join(folder,"A walk.md"),"# A walk\n\nCheck the map.");
  const plugin = join(folder, ".obsidian", "plugins", "example");
  mkdirSync(plugin, {recursive:true});
  writeFileSync(join(plugin, "settings.json"), "{}");
  const target = "migration-fixture";
  let sent = 0;
  let uploaded: string[] = [];
  page.on("request", r => {
    if (r.url().includes("/api/import/")) sent++;
    if (r.url().includes("/api/import/bundle")) uploaded = r.postDataJSON().files.map((f:{rel_path:string}) => f.rel_path);
  });
  try {
    await home(page);
    await runCommand(page, "Import Notes", "Import Notes");
    const modal = page.getByTestId("import-notes-modal");
    await modal.getByRole("button",{name:/Notion Export/}).click();
    await expect(modal).toContainText("Include subpages");
    await modal.getByRole("button",{name:/Obsidian vault/}).click();
    await modal.getByTestId("import-target-dir").fill(target);
    const review = modal.getByRole("group",{name:"Review import"});
    await modal.getByTestId("import-file-input").setInputFiles({name:"Export.zip", mimeType:"application/zip", buffer:Buffer.from("sample")});
    await expect(review).toContainText("the entire file");
    await modal.getByText("Cancel selection").click();
    const select = () => modal.getByTestId("import-folder-input").setInputFiles(folder);
    await select();
    await expect(review).toContainText(target);
    await expect(review).toContainText("Excluded 1 hidden file");
    await audit(page, '[data-testid="import-notes-modal"]');
    await modal.getByText("Cancel selection").click();
    expect(sent).toBe(0);
    await modal.getByRole("button",{name:/Auto-detect/}).click();
    await select();
    await expect(review).toContainText("Obsidian vault");
    await modal.getByText("Start import").click();
    await expect(modal.getByTestId("import-report")).toContainText("Notes created");
    expect(sent).toBe(1);
    expect(uploaded).toEqual(["My export/A walk.md"]);
    const path = ((await (await request.get("/api/files",{headers:{"x-kandinsky":"1"}})).json()) as string[])
      .find(p => p.startsWith(target+"/") && p.endsWith("A walk.md"));
    expect(path).toBeTruthy();
  } finally {
    await request.post("/api/fs/trash", {headers:{"x-kandinsky":"1"},params:{path:target}});
  }
});

test("a recurring reminder survives reload, snoozes, and returns to its schedule", async ({page}) => {
  const now = new Date(2026, 6, 1, 10, 0);
  await page.clock.install({ time: now });
  await home(page);
  const open = () => runCommand(page, "Reminders: add", "Reminders: add");
  await open();
  const panel = page.getByRole("region", {name: "Personal reminders"});
  await panel.getByLabel("Reminder title").fill("Walk");
  await panel.getByLabel("Remind me at").fill(localMinute(new Date(+now+120000)));
  await panel.getByLabel("Repeat reminder").selectOption("daily");
  await panel.getByText("Add reminder").click();
  await expect(panel.getByText("Walk")).toBeVisible();
  await audit(page, '[aria-label="Personal reminders"]');
  await page.reload();
  await page.getByText("Finish the GW notes.").waitFor();
  await open();
  await page.clock.fastForward(145000);
  await panel.getByText("Snooze 10 min").click();
  await expect(panel.getByText("Done")).toHaveCount(0);
  await page.clock.fastForward(620000);
  await panel.getByText("Done").click();
  await panel.getByText("Reschedule").click();
  await expect(panel.getByLabel("Remind me at")).toHaveValue("2026-07-02T10:02");
  await panel.getByLabel("Repeat reminder").selectOption("weekly");
  await panel.getByText("Save changes").click();
  await expect(panel).toContainText("weekly");
  await panel.getByText("Remove", {exact:true}).click();
  await expect(panel.getByText("Walk")).toHaveCount(0);
});

test("Alt+P previews a file or Base row while keeping the current tab open", async ({page,request}) => {
  const headers = {"x-kandinsky":"1"};
  const put = (path:string, text:string) => request.put("/api/file",{headers,data:{path,text}});
  const note = "Peek sample.md", base = "Peek list.base";
  try {
    await put(note, "# A small preview\n\nThe ferry leaves at noon.\n");
    await put(base, 'filters: \'file.name == "Peek sample"\'\nviews:\n  - type: table\n    name: My list\n    order: [file.name]\n');
    await home(page);
    const card = page.getByTestId("hover-preview");
    const row = page.getByTestId("sidebar").locator('[data-preview-path="Peek sample.md"]');
    await expect(row).toBeVisible();
    await row.press("Alt+p");
    await expect(card).toContainText("ferry leaves");
    await page.keyboard.press("Escape");
    await expect(card).toBeHidden();
    await openFile(page,base);
    const cell = page.locator('tr[data-preview-path="Peek sample.md"] [role=gridcell]').first();
    await expect(cell).toBeVisible();
    await cell.press("Alt+p");
    await expect(card).toContainText("ferry leaves");
    await expect(cell).toBeVisible();
  } finally {
    for (const path of [note,base]) await request.post("/api/fs/trash",{headers,params:{path}});
  }
});
