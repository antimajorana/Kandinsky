import { test, expect } from "@playwright/test";
import { runCommand } from "./open";

test("a standalone core cannot read a desktop backup plan or write a ZIP", async ({request}) => {
  const headers = { "x-kandinsky": "1", "content-type": "application/json" };
  expect((await request.get("/api/backups", {headers})).status()).toBe(403);
  expect((await request.post("/api/backups", {headers, data:JSON.stringify("run")})).status()).toBe(403);
  expect((await request.post("/api/backups", {headers, data:{choose:"somewhere"}})).status()).toBe(422);
});

test("desktop backups require a folder, opt in explicitly, and show verification errors", async ({page}) => {
  await page.addInitScript(() => { Object.assign(window, {__kandinskyDesktop:true}); });
  const calls: string[] = [];
  let daily = false, picked = false;
  await page.route("**/api/backups", async r => {
    const req = r.request();
    if (req.method() === "POST") {
      const action = req.postDataJSON();
      calls.push(action);
      if (action === "choose") picked = true;
      if (action === "enable" || action === "disable") daily = action === "enable";
      if (action === "verify" && daily) return r.fulfill({ status:400, json:{error:"Backup bytes have changed."} });
    }
    await r.fulfill({json:{
      folder:picked ? "Backup drive" : "", daily, failure:null,
      last:picked ? {name:"Kandinsky-copy.zip", time:1700000000, files:8, bytes:600, digest:"example"} : null
    }});
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await runCommand(page, "backups", "Recovery Center");
  const dialog = page.getByRole("dialog", {name:"Recovery Center"});
  await dialog.getByText("Vault backups", {exact:true}).click();
  await expect(dialog.getByText(/unencrypted ZIP/)).toBeVisible();
  expect(calls).toEqual([]);
  await dialog.getByRole("button", {name:"Choose folder and back up…"}).click();
  await expect(dialog.getByText("Backup saved and verified.")).toBeVisible();
  const toggle = dialog.getByRole("checkbox", {name:/Back up daily/});
  await expect(toggle).not.toBeChecked();
  const verify = dialog.getByRole("button", {name:"Verify ZIP"});
  await verify.click();
  await expect(dialog.getByText(/still matches/)).toBeVisible();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await verify.click();
  await expect(dialog.getByRole("alert")).toContainText("Backup bytes have changed");
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await dialog.getByRole("button", {name:"Back up now"}).click();
  await dialog.getByRole("button", {name:"Show in folder"}).click();
  await expect.poll(() => calls).toEqual(["choose","verify","enable","verify","disable","run","reveal"]);
});
