import { expect, test } from "@playwright/test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { WS } from "../playwright.config";
import { openFile } from "./open";

test("Windows setup waits for saved notes and keeps the editor locked until consent returns", async ({ page, request }) => {
  const path = "notes/update-draft.md";
  const headers = { "x-kandinsky": "1" };
  const original = "A quiet morning.\n";
  const read = async () => (await (await request.get("/api/file", {headers, params:{path}})).json()).text;
  expect((await request.put("/api/file", { headers, data:{path, text:original} })).ok()).toBe(true);
  try {
    let blocked = true;
    await page.route("**/api/file", route => {
      if (blocked && route.request().method() === "PUT" && route.request().postDataJSON().path === path) {
        return route.fulfill({ status:503, body:"Save failed" });
      }
      return route.continue();
    });
    await page.route("**/api/version", route => route.fulfill({ json:{version:"1.3.0",api:1,ui:"abc"} }));
    await page.addInitScript(() => {
      localStorage.setItem("kandinsky.updates.staged", JSON.stringify({tag:"v1.4.0",sha:"a".repeat(64)}));
      Object.assign(window, { __kandinskyNativeWeb:true, __kandinskyDesktop:true,
        __TAURI_INTERNALS__: { invoke: async (method: string) => {
          if (method !== "install_update") throw Error();
          return new Promise(resolve => Reflect.set(window, "declineUpdate", () => resolve(false)));
        } }
      });
    });
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await openFile(page, "update-draft.md");
    const note = page.locator('.cm-editor[data-note="notes/update-draft.md"] .cm-content:visible');
    await note.getByText("A quiet morning.", {exact:true}).click();
    await page.keyboard.press("i");
    await page.keyboard.insertText("Keep this draft");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("editor-save-failed")).toBeVisible();
    await page.keyboard.press("Meta+,");
    await page.getByTestId("settings-nav-about").click();
    const panel = page.getByRole("region", {name:"Windows updates"});
    const install = panel.getByRole("button", {name:"Install update"});
    await install.click();
    await expect(panel.getByRole("alert")).toContainText("Save your open tabs first");
    expect(await page.evaluate(() => Reflect.has(window, "declineUpdate"))).toBe(false);
    expect(await read()).toBe(original);

    blocked = false;
    await install.click();
    await expect.poll(() => page.evaluate(() => Reflect.has(window, "declineUpdate"))).toBe(true);
    expect(await read()).toContain("Keep this draft");
    const dialog = page.getByRole("dialog", {name:"Preparing update"});
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+p");
    await expect(page.getByTestId("palette")).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await page.evaluate(() => Reflect.get(window, "declineUpdate")());
    await expect(dialog).toHaveCount(0);
    await expect(install).toBeEnabled();
    await openFile(page, "update-draft.md");
    await expect(note).toContainText("Keep this draft");
  } finally {
    await page.close();
    for (const file of [path, ".kandinsky/cache/recovery/" + path]) rmSync(join(WS, file), { force:true });
  }
});
