import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { join } from "node:path";
import { rmSync } from "node:fs";
import { WS } from "../playwright.config";
import { runCommand } from "./open";
import { historyLines, previewSelection } from "../src/lib/history-selection";

const headers = { "x-kandinsky": "1" };
const saved = "Café ☕\r\nKeep this.\r\nVersion A\r\nSame\nEnd";
const current = "Title\r\nKeep this.\r\nVersion B\nSame\nEnd\n";
const label = "Before the rewrite";

async function write(request: APIRequestContext, path: string, text: string) {
  expect((await request.put("/api/file", {headers, data:{path, text}})).ok()).toBe(true);
}
async function read(request: APIRequestContext, path: string) {
  const response = await request.get("/api/file", {headers, params:{path}});
  return response.ok() ? (await response.json()).text : null;
}
async function versions(request: APIRequestContext, path: string) {
  await write(request, path, saved);
  const snapshot = await request.post("/api/history/snapshot", {headers, data:{path, label}});
  expect(snapshot.ok()).toBe(true);
  await write(request, path, current);
  return (await snapshot.json()).id as string;
}
async function selectVersion(page: Page, path: string) {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await runCommand(page, "Recovery Center", "Recovery Center");
  const recovery = page.getByRole("dialog", {name:"Recovery Center"});
  await recovery.getByLabel("Find file versions").fill(path);
  await recovery.getByRole("button").filter({hasText:path}).first().click();
  const modal = page.getByTestId("page-history-modal");
  await modal.getByTestId("history-entry-row").filter({hasText:label}).first().click();
  await modal.getByRole("button", {name:"Choose changes", exact:true}).click();
  return modal;
}

test("the result preview preserves mixed endings, insertion boundaries and the last character", () => {
  const lines = "one\r\ntwo\rthree\n\nend";
  expect(historyLines(lines)).toEqual(["one\r\n","two\r","three\n","\n","end"]);
  expect(previewSelection(historyLines("old\r\nsame\n"), historyLines("same\nnew"), [[0,1,0,0]])).toBe("old\r\nsame\nnew");
  expect(previewSelection([], historyLines("remove"), [[0,0,0,1]])).toBe("");
});

test("Recovery Center restores only checked changes and snapshots the previous file", async ({page,request}) => {
  const path = "notes/restore-parts.md";
  const expected = "Café ☕\r\nKeep this.\r\nVersion B\nSame\nEnd";
  try {
    await versions(request, path);
    const modal = await selectVersion(page, path);
    const restore = modal.getByRole("button", {name:"Restore selected"});
    await expect(restore).toBeDisabled();
    await expect(modal.getByRole("checkbox")).toHaveCount(3);
    await modal.getByLabel("Restore change 3").check();
    await modal.getByLabel("Restore change 1").check();
    await modal.getByRole("button", {name:"Preview result"}).click();
    await expect.poll(() => modal.getByTestId("history-preview").textContent()).toBe(expected);
    expect(await read(request,path)).toBe(current);
    await restore.click();
    await expect(modal).toBeHidden();
    expect(await read(request,path)).toBe(expected);
    const history = await request.get("/api/history", {headers, params:{path}});
    const entry = (await history.json()).entries.find((e: {label:string}) => e.label === "Before restore");
    const before = await request.get("/api/history/entry", {headers, params:{path,source:entry.source,id:entry.id}});
    expect((await before.json()).old_text).toBe(current);
  } finally { rmSync(join(WS,path), {force:true}); }
});

test("a stale selection cannot overwrite the note and can still be saved separately on a narrow screen", async ({page,request}) => {
  const path = "notes/restore-conflict.md", copy = "Recovered/restore-conflict.md";
  try {
    await versions(request,path);
    await page.setViewportSize({width:390,height:844});
    const modal = await selectVersion(page,path);
    await expect(modal.getByLabel("Restore change 2")).toBeVisible();
    await modal.getByLabel("Restore change 2").check();
    expect(await modal.locator(".hist-modal").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await write(request,path,"A later edit");
    const restore = modal.getByRole("button",{name:"Restore selected"});
    await restore.click();
    await expect(modal.getByRole("alert")).toContainText("note or snapshot changed");
    await expect(restore).toBeDisabled();
    await modal.getByRole("button",{name:"Save a copy"}).click();
    await expect(modal).toBeHidden();
    expect(await read(request,path)).toBe("A later edit");
    expect(await read(request,copy)).toBe("Title\r\nKeep this.\r\nVersion A\r\nSame\nEnd\n");
  } finally {
    for (const p of [path,copy]) rmSync(join(WS,p), {force:true});
  }
});

test("locked notes can be compared without allowing in-place recovery", async ({page,request}) => {
  const path = "notes/locked-restore.md";
  const locked = "---\r\nlocked: true\r\n---\r\n" + current;
  try {
    await versions(request,path);
    await write(request,path,locked);
    const modal = await selectVersion(page,path);
    await expect(modal.getByRole("status")).toContainText("page is locked");
    await modal.getByLabel("Restore change 1").check();
    await expect(modal.getByRole("button",{name:"Restore selected"})).toBeDisabled();
    await expect(modal.getByRole("button",{name:"Save a copy"})).toBeEnabled();
    await modal.getByRole("button",{name:"Cancel selection"}).click();
    await expect(modal.getByTestId("history-restore-btn")).toBeDisabled();
    expect(await read(request,path)).toBe(locked);
  } finally { rmSync(join(WS,path), {force:true}); }
});

test("selective restore requires both a valid preview and exact change boundaries", async ({request}) => {
  const path = "notes/restore-validation.md";
  try {
    const version = { path, id:await versions(request,path), source:"snapshot" };
    const response = await request.get("/api/history/entry",{headers,params:version});
    const tag = response.headers().etag;
    const {parts} = await response.json();
    expect(parts).toHaveLength(3);
    const url = "/api/history/restore-parts";
    expect((await request.post(url,{headers,data:{version,parts}})).status()).toBe(400);
    for (const invalid of [[],[[0,5,0,5]],[parts[0],parts[0]],[parts[2],parts[0]]]) {
      expect((await request.post(url,{headers:{...headers,"if-match":tag},data:{version,parts:invalid}})).status()).toBe(400);
    }
    expect(await read(request,path)).toBe(current);
  } finally { rmSync(join(WS,path), {force:true}); }
});
