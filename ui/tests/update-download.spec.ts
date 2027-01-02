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
        if (method === "install_update") {
          calls.push(method);
          if (data?.tag !== "v1.20.0" || data.sha !== "a".repeat(64) || Object.keys(data).length !== 2) throw Error("Unexpected setup arguments");
          const error = Reflect.get(window, "installError");
          if (error) throw error;
          return new Promise<boolean>(resolve => Reflect.set(window, "finishSetup", resolve));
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

test("setup requires a separate action, ignores repeated clicks and returns focus after declining", async ({page}) => {
  const panel = await setup(page);
  const install = panel.getByRole("button", {name: "Install update"});
  await expect(install).toHaveCount(0);
  await panel.getByText("Check for updates").click();
  await panel.getByRole("button", {name:"Download and verify"}).click();
  await expect(install).toBeEnabled();
  expect(await calls(page)).toEqual(["download_update"]);
  await install.press("Enter");
  await expect.poll(() => calls(page)).toEqual(["download_update", "install_update"]);
  await expect(install).toBeDisabled();
  await expect(panel.getByRole("button",{name:"Show in folder"})).toBeDisabled();
  await install.evaluate((button: HTMLButtonElement) => button.click());
  await page.evaluate(() => Reflect.get(window, "finishSetup")(false));
  await expect(install).toBeFocused();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  expect(await calls(page)).toEqual(["download_update", "install_update"]);
  await install.click();
  await expect.poll(() => calls(page)).toEqual(["download_update", "install_update", "install_update"]);
  await page.evaluate(() => Reflect.get(window, "finishSetup")(true));
  await expect(page.locator("dialog.update-handoff:modal")).toContainText("Closing Kandinsky");
  await page.keyboard.press("Control+p");
  await expect(page.getByTestId("palette")).toHaveCount(0);
  await expect(install).toHaveCount(0);
});

test("setup can be retried after a refusal but a changed download loses its receipt", async ({page}) => {
  const panel = await setup(page);
  const check = panel.getByRole("button",{name:"Check for updates"});
  const manual = panel.getByRole("button",{name:"Download and verify"});
  const install = panel.getByRole("button",{name:"Install update"});
  await check.click();
  await manual.click();
  await page.evaluate(() => Reflect.set(window, "installError", "Close the other Kandinsky windows and try again."));
  await install.click();
  await expect(panel.getByRole("alert")).toContainText("Close the other");
  await expect(install).toBeEnabled();
  await expect(panel.getByRole("button", {name:"Show in folder"})).toBeEnabled();
  await page.evaluate(() => Reflect.set(window, "installError", "Check the download again"));
  await install.click();
  await expect(panel.getByRole("alert")).toContainText("missing or changed");
  await expect(install).toHaveCount(0);
  await expect(manual).toBeEnabled();
  expect(await page.evaluate(() => localStorage.getItem("kandinsky.updates.staged"))).toBeNull();
  expect(await calls(page)).toEqual(["download_update", "install_update", "install_update"]);
});

test("weekly downloads offer in-app review without starting setup", async ({page}) => {
  await page.clock.install();
  const panel = await setup(page);
  await panel.getByLabel("Check weekly").check();
  await panel.getByLabel("Download automatically").check();
  await page.getByTestId("nav-home").click();
  await page.clock.fastForward(31000);
  await page.getByRole("button", {name:"Review update"}).click();
  await expect(panel.getByRole("button", {name:"Install update"})).toBeEnabled();
  expect(await calls(page)).toEqual(["download_update"]);
});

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
