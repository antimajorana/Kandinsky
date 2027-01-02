import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { runCommand } from "./open";
import { WS } from "../playwright.config";
import { rmSync } from "node:fs";
import { join } from "node:path";

const headers = {"x-kandinsky":"1"};
const layout = ".kandinsky/cache/layout.json", history = ".kandinsky/cache/layout-history.json", shell = ".kandinsky/cache/shell.json";
const put = async (request:APIRequestContext,path:string,text:string) => {
  expect((await request.put("/api/file",{headers,data:{path,text}})).ok()).toBeTruthy();
};
async function read(request:APIRequestContext,path:string) {
  const result = await request.get("/api/file",{headers,params:{path}});
  return result.ok() ? (await result.json()).text as string : "";
}


// Desktop deep links are handled after session restoration. Opening from a
// startup palette could type into the previous vault query before Home loaded.
async function startNote(page: Page) {
  await page.goto("/?open=notes%2Fhubbard.md");
  await expect(page.locator('.cm-editor[data-note="notes/hubbard.md"]:visible')).toBeVisible();
}
async function openJournal(page: Page) {
  await page.evaluate(() => (window as any).__kandinsky.open("journal.md"));
  await expect(page.locator('.cm-editor[data-note="journal.md"]:visible')).toBeVisible();
}

test("a damaged session falls back to the last disk layout with legacy tabs", async ({page,request}) => {
  await startNote(page);
  const tab = page.locator(".document-group .dv-tab").filter({hasText:"hubbard"}).first();
  await expect(tab).toBeVisible();
  await expect.poll(() => read(request,layout)).toContain("hubbard.md");
  const saved = JSON.parse(await read(request,layout));
  for (const p of Object.values<any>(saved.panels)) p.tabComponent = "atlas";
  await put(request,layout,JSON.stringify(saved));
  await page.addInitScript(() => {
    const key = Object.keys(sessionStorage).find(k=>k.startsWith("kandinsky.layout.window"));
    if (key) sessionStorage.setItem(key,JSON.stringify({panels:{},grid:{root:{data:[{data:{views:["missing"]}}]}}}));
  });
  await page.reload();
  await expect(tab).toBeVisible();
});

// Only this client should restore sessions. A failed navigation must not
// change the startup behavior of the other windows sharing the test vault.
async function restoreSessions(page: Page) {
  await page.route("**/api/config", async route => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    json.config.ui.restore_layout = true;
    await route.fulfill({response, json});
  });
}

test("a restored session reopens a closed file and can return to an earlier layout", async ({page,request}) => {
  test.setTimeout(60_000);
  await restoreSessions(page);
  for (const p of [layout,history,shell]) rmSync(join(WS,p),{force:true});
  try {
    await startNote(page);
    const tab = (name:string) => page.locator(".document-group .dv-tab").filter({hasText:name}).first();
    await expect.poll(() => read(request,history)).toContain("hubbard.md");
    await openJournal(page);
    await expect.poll(() => read(request,history)).toContain("journal.md");
    await tab("journal").click({button:"middle"});
    await expect.poll(async () => JSON.parse(await read(request,shell)||"{}").closedTabs?.files).toContainEqual({path:"journal.md",kind:"editor"});
    await expect.poll(() => read(request,layout)).not.toContain("journal.md");
    await page.reload();
    await expect(tab("hubbard")).toBeVisible();
    await expect(tab("journal")).toHaveCount(0);
    await page.keyboard.press("Control+Shift+t");
    await expect(tab("journal")).toBeVisible();
    await runCommand(page,"Recovery Center","Recovery Center");
    const dialog = page.getByRole("dialog",{name:"Recovery Center"});
    const earlier = dialog.locator("summary").filter({hasText:"Earlier layouts"});
    await expect(earlier).toBeVisible();
    await expect(dialog.getByRole("button",{name:"Restore layout"})).toHaveCount(0);
    await earlier.press("Enter");
    // The same note may also have an unsaved draft listed above its layouts.
    await dialog.locator(".entry").filter({hasText:"hubbard.md",hasNotText:"journal.md"})
      .getByRole("button",{name:"Restore layout"}).first().click();
    await expect(dialog).toBeHidden();
    await expect(tab("journal")).toHaveCount(0);
    await expect(tab("hubbard")).toBeVisible();
  } finally {
    await page.close();
    for (const p of [layout,history,shell]) rmSync(join(WS,p),{force:true});
  }
});

test("layouts saved in another window survive a checkpoint conflict", async ({page, request}) => {
  await restoreSessions(page);
  for (const p of [layout,history,shell]) rmSync(join(WS,p),{force:true});
  let conflict = false;
  try {
    await page.route("**/api/file", async route => {
      const req = route.request();
      if (!conflict && req.method() === "PUT" && req.postDataJSON().path === history && req.postDataJSON().text.includes("journal.md")) {
        conflict = true;
        const earlier = await read(request,history);
        await put(request,history,earlier.replaceAll("hubbard.md","other-window.md"));
        return route.fulfill({ status:409, body:"Concurrent write" });
      }
      return route.continue();
    });
    await startNote(page);
    await expect.poll(() => read(request,history)).toContain("hubbard.md");
    await openJournal(page);
    await expect.poll(() => read(request,history)).toContain("journal.md");
    expect(conflict).toBe(true);
    expect(await read(request,history)).toContain("other-window.md");
  } finally {
    await page.close();
    for (const p of [layout,history,shell]) rmSync(join(WS,p),{force:true});
  }
});

test("Recovery Center saves a draft without replacing an earlier copy", async ({page,request}) => {
  const path = ".kandinsky/cache/recovery/Inbox/Lost draft.md", first="Recovered/Lost draft.md", second="Recovered/Lost draft (2).md";
  try {
    await put(request,path,"Second version");
    await put(request,first,"First version");
    await page.goto("/");
    await runCommand(page,"Recovery Center","Recovery Center");
    const dialog = page.getByRole("dialog",{name:"Recovery Center"});
    const review = dialog.locator(".entry").filter({hasText:"Inbox/Lost draft.md"}).getByRole("button",{name:"Review"});
    await review.press("Enter");
    await expect(dialog.getByLabel("Draft preview")).toBeFocused();
    await expect(dialog.getByLabel("Draft preview")).toHaveValue("Second version");
    await dialog.getByRole("button",{name:"Back",exact:true}).press("Enter");
    await expect(review).toBeFocused();
    await review.press("Enter");
    await dialog.getByRole("button",{name:"Save a copy"}).click();
    await expect(dialog).toBeHidden();
    expect(await read(request,first)).toBe("First version");
    expect(await read(request,second)).toBe("Second version");
    expect(await read(request,path)).toBe("Second version");
  } finally {
    await page.close();
    for (const p of [path,first,second]) rmSync(join(WS,p),{force:true});
  }
});
