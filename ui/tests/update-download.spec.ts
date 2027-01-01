import { test, expect, type Page } from "@playwright/test";

const feed = "https://api.github.com/repos/antimajorana/Kandinsky/releases/latest";

async function setup(page: Page) {
  await page.addInitScript(() => {
    const calls: string[] = [];
    Object.assign(window, {__kandinskyNativeWeb:true, __kandinskyDesktop:true, calls,
      __TAURI_INTERNALS__: {invoke: async (method: string, data?: Record<string, string>) => {
        if (method === "cancel_update") {
          calls.push("cancelled");
          Reflect.get(window, "finish")?.("a".repeat(64));
          return;
        }
        if (method !== "download_update" && method !== "show_update") throw Error();
        if (data?.tag !== "v1.20.0" || Object.keys(data).some(k => k !== "tag" && k !== "sha")) throw Error();
        calls.push(method);
        if (Reflect.get(window, "fail")) throw Error("Verification failed");
        if (Reflect.get(window, "hold")) return new Promise(resolve => Reflect.set(window, "finish", resolve));
        return "a".repeat(64);
      }}
    });
  });
  await page.route("**/api/version", route => route.fulfill({ json:{version:"1.1.0",api:1,ui:"abc"} }));
  await page.route(feed, route => route.fulfill({ json:{tag_name:"v1.20.0", draft:false, prerelease:false,
    assets:[{name:"Kandinsky_1.20.0_x64-setup.exe",size:9,browser_download_url:"https://example.org/setup.exe"}]} }));
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.keyboard.press("Meta+,");
  await page.getByTestId("settings-nav-about").click();
  return page.getByRole("region", {name:"Windows updates"});
}

const calls = (page: Page) => page.evaluate(() => Reflect.get(window, "calls") as string[]);

test("checking never installs, and a changed installer must be downloaded again", async ({page}) => {
  const panel = await setup(page);
  await panel.getByText("Check for updates").click();
  const manual = panel.getByRole("button",{name:"Download and verify"});
  await expect(manual).toBeVisible();
  expect(await calls(page)).toEqual([]);
  await page.evaluate(() => Reflect.set(window, "fail", true));
  await manual.click();
  await expect(panel.getByRole("alert")).toContainText("Couldn’t download");
  await page.evaluate(() => Reflect.set(window, "fail", false));
  await manual.click();
  await expect(panel).toContainText("Checksum verified for v1.20.0");
  expect(await calls(page)).toEqual(["download_update","download_update"]);
  await page.evaluate(() => Reflect.set(window, "fail", true));
  await panel.getByText("Show in folder").click();
  await expect(panel.getByRole("alert")).toContainText("missing or changed");
  await expect(manual).toBeVisible();
  expect(await calls(page)).toEqual(["download_update","download_update","show_update"]);
});

test("a successful check clears a saved download when the release is withdrawn", async ({page}) => {
  const panel = await setup(page);
  const check = panel.getByText("Check for updates");
  await check.click();
  await panel.getByRole("button", {name:"Download and verify"}).click();
  await expect(panel.getByText("Show in folder")).toBeVisible();
  await page.route(feed, route => route.fulfill({ json:{tag_name:"v1.1.0", draft:false, prerelease:false} }));
  await check.click();
  await expect(panel).toContainText("No newer stable release");
  await expect(panel.getByText("Show in folder")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("kandinsky.updates.staged"))).toBeNull();
  expect(await calls(page)).toEqual(["download_update"]);
});

test("weekly checks require separate download consent and respect cancellation in flight", async ({page}) => {
  await page.clock.install();
  const panel = await setup(page);
  await page.evaluate(() => Reflect.set(window, "hold", true));
  const weekly = panel.getByLabel("Check weekly");
  await weekly.check();
  const transfer = panel.getByLabel("Download automatically");
  await expect(transfer).not.toBeChecked();
  await transfer.check();
  await page.clock.fastForward(31000);
  await expect(panel.getByRole("button", {name:"Cancel"})).toBeVisible();
  await weekly.uncheck();
  await expect.poll(() => calls(page)).toEqual(["download_update", "cancelled"]);
  await expect(panel.getByRole("button", {name:"Cancel"})).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("kandinsky.updates.staged"))).toBeNull();
  await weekly.check();
  await expect(transfer).not.toBeChecked();
});
