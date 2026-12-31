import { test, expect } from "@playwright/test";
import { WS } from "../playwright.config";
import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";

test("create an evergreen note and find it with existing inline and frontmatter tags", async ({page,request})=>{
  const headers = {"x-kandinsky":"1"};
  await request.put("/api/file", {headers,data:{path:"spruce-example.md",text:"---\ntags: [evergreen]\n---\n# Spruce\n"}});
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  async function command(name:string) {
    await page.keyboard.press("Control+p");
    await page.keyboard.type(">"+name);
    await page.getByTestId("palette-item").filter({hasText:name}).first().click();
  }
  await command("New evergreen note");
  await page.getByPlaceholder("What idea do you want to keep?").fill("Evergreen example");
  await page.keyboard.press("Enter");
  await expect(page.locator('.live-cm[data-note*="Evergreen example"]')).toBeVisible();
  await command("Browse evergreen notes");
  await expect(page.locator(".view-switch")).toContainText("Evergreen");
  const file = join(WS,".kandinsky/evergreen.base");
  const src = readFileSync(file,"utf8");
  const res = await (await request.post("/api/base/query",{headers,data:{src}})).json();
  expect(res.error).toBeNull();
  expect(res.views.map((v:{name:string})=>v.name)).toEqual(["Evergreen","Needs links","Revisit"]);
  const paths = res.views[0].rows.map((r:{path:string})=>r.path);
  expect(paths).toContain("spruce-example.md");
  expect(paths.some((s:string)=>s.endsWith("Evergreen example.md"))).toBeTruthy();
  expect(paths).not.toContain("FOCUS.md");
  writeFileSync(file, src+"# personal columns\n");
  await command("Browse evergreen notes");
  await expect(page.locator(".view-switch")).toContainText("Evergreen");
  expect(readFileSync(file,"utf8")).toContain("personal columns");
});
