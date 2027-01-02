import { test, expect, type Page } from "@playwright/test";
import { runCommand } from "./open";

async function home(page: Page) {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
}
async function settings(page: Page) {
  await page.keyboard.press("Meta+,");
  await page.getByRole("navigation", { name: "Settings pages" }).getByRole("button", { name: "Appearance" }).click();
}

test("all workspace themes share one icon rail without losing tabs, files or keyboard access", async ({page}) => {
  await home(page);
  await settings(page);
  const choices = page.getByRole("group", {name: "Workspace layout"});
  await expect(page.getByRole("heading", { name: "Colour presets" })).toBeVisible();
  await expect(choices).toBeVisible();
  await expect(page.getByTestId("settings-advanced")).toHaveJSProperty("open", false);
  const sidebar = page.getByTestId("sidebar");
  const apps = sidebar.getByTestId("apps");
  const homeTab = sidebar.getByTestId("nav-home");
  const style = page.locator("html");
  for (const name of ["Kandinsky", "Notion", "Folio", "Obsidian"]) {
    await choices.getByRole("radio", {name,exact:true}).check();
    await expect(style).toHaveAttribute("data-workspace-theme", name.toLowerCase());
    await expect(sidebar.getByRole("tree")).toBeVisible();
    await expect(sidebar.getByRole("button",{name:"Search",exact:true})).toBeVisible();
    await expect(page.getByTestId("recent-tabs")).toBeVisible();
    await expect(homeTab).toBeVisible();
    await expect(homeTab).toHaveAccessibleName("Home");
    await expect(homeTab.locator("svg:visible")).toHaveCount(1);
    await expect(homeTab).toHaveAttribute("title", /Home/);
    expect((await apps.boundingBox())!.width).toBeLessThan(55);
    await expect(homeTab.getByText("Home", {exact:true})).toHaveCount(0);
    const rail = sidebar.getByRole("navigation", {name:"Primary"});
    expect((await rail.boundingBox())!.width).toBeLessThan(55);
    await expect(rail.getByRole("button", {name:"More tools"})).toBeVisible();
  }
  await page.reload();
  await expect(style).toHaveAttribute("data-workspace-theme", "obsidian");
  await expect(homeTab).toBeVisible();
  await homeTab.press("Enter");
  await page.getByText("Finish the GW notes.").waitFor();
  await settings(page);
  await expect(choices).toBeVisible();
  await choices.getByRole("radio", {name:"Obsidian"}).press("ArrowRight");
  await expect(style).toHaveAttribute("data-workspace-theme","folio");
  await choices.getByRole("radio", {name:"Kandinsky"}).check();
  await expect(style).toHaveAttribute("data-workspace-theme","kandinsky");
});

test("the icon rail keeps named keyboard controls with forced colours and at narrow widths", async ({page}) => {
  await page.emulateMedia({forcedColors:"active", reducedMotion:"reduce"});
  await page.setViewportSize({width:1024,height:690});
  await page.addInitScript(() => localStorage.setItem("kandinsky.workspace-theme", JSON.stringify("obsidian")));
  await home(page);
  const nav = page.getByRole("navigation", {name:"Primary"});
  const search = nav.getByRole("button", {name:"Search", exact:true});
  await expect(search).toBeVisible();
  await search.focus();
  await page.keyboard.press("Tab");
  await expect(nav.getByRole("button", {name:"New note",exact:true})).toBeFocused();
  const tree = page.getByRole("tree", {name:"Vault files"});
  await expect(tree).toBeVisible();
  await expect(tree.getByRole("treeitem").first()).toHaveAccessibleName(/\S+/);
  const toggle = page.getByTestId("sidebar-toggle");
  await toggle.press("Enter");
  await expect(toggle).toHaveAccessibleName("Keep sidebar open");
  await toggle.press("Enter");
  await expect(tree).toBeVisible();
  await settings(page);
  await expect(page.getByRole("radio", {name:"Obsidian"})).toBeChecked();
});

async function windows(page: Page) {
  await page.addInitScript(() => {
    const schedules: {scope:string;times:number[]}[] = [];
    Object.assign(window, {__kandinskyNativeWeb: true, __kandinskyDesktop: true, schedules,
      __TAURI_INTERNALS__: { invoke: async (method:string, data:{scope:string;times:number[]}) => {
        if (method !== "schedule_reminders") throw Error("not available");
        schedules.push(data);
        if (Reflect.get(window, "failSchedule")) throw Error("Permission denied");
        await Reflect.get(window, "scheduleGate");
        return data.times.length;
      }}});
  });
}

async function reminderPanel(page: Page) {
  await windows(page);
  await home(page);
  await runCommand(page, "Reminders: add", "Reminders: add");
  const panel = page.getByRole("region", {name:"Personal reminders"});
  const check = panel.getByRole("checkbox", { name:/Windows alerts/ });
  await expect(check).toBeVisible();
  const calls = () => page.evaluate(() => Reflect.get(window,"schedules") as {scope:string;times:number[]}[]);
  return {panel, check, calls};
}

async function addAppointment(page: Page) {
  const controls = await reminderPanel(page);
  await expect(controls.check).not.toBeChecked();
  await controls.panel.getByLabel("Reminder title").fill("Personal appointment");
  await controls.panel.getByText("Add reminder").click();
  await expect(controls.panel.getByText("Personal appointment")).toBeVisible();
  return controls;
}

test("Windows alerts stay private, cancellable and recover from refused schedules", async ({page}) => {
  const {panel, check, calls} = await addAppointment(page);
  expect(await calls()).toEqual([]);
  await check.check();
  await expect(panel.getByRole("status")).toContainText("1 scheduled");
  expect(JSON.stringify(await calls())).not.toContain("Personal appointment");
  const original = (await calls())[0].times[0];
  await panel.getByText("Reschedule").click();
  await panel.getByLabel("Remind me at").fill("2090-06-01T10:00");
  await panel.getByText("Save changes").click();
  await expect.poll(async () => (await calls()).at(-1)?.times[0]).toBeGreaterThan(original);
  await page.evaluate(() => Reflect.set(window,"failSchedule",true));
  await check.uncheck();
  await expect(panel.getByRole("alert")).toContainText("Windows");
  await page.evaluate(() => Reflect.set(window,"failSchedule",false));
  await panel.getByText("Retry").click();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  expect((await calls()).at(-1)?.times).toEqual([]);
  await expect(panel.getByText("Personal appointment")).toBeVisible();
});

test("Windows alerts retry the intended opt-out after a storage failure", async ({page}) => {
  const {panel, check, calls} = await addAppointment(page);
  await check.check();
  await expect(panel.getByRole("status")).toContainText("1 scheduled");
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.endsWith(":windows")) throw new DOMException("Storage full", "QuotaExceededError");
      write.call(this, key, value);
    };
    Reflect.set(window, "restoreWrites", () => { Storage.prototype.setItem = write; });
  });
  await check.click();
  await expect(check).toBeChecked();
  await expect(panel.getByRole("alert")).toContainText("storage permissions");
  await page.evaluate(() => {
    Reflect.get(window, "restoreWrites")();
    window.dispatchEvent(new Event("focus"));
  });
  await panel.getByRole("button", {name: "Retry"}).click();
  await expect(check).not.toBeChecked();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect.poll(async () => (await calls()).map(call => call.times.length)).toEqual([1, 0]);
});

test("Windows opt-out in another window follows pending work and cancels queued registrations", async ({page, context}) => {
  const first = await addAppointment(page);
  await page.evaluate(() => {
    const gate = new Promise<void>(resolve => Reflect.set(window, "releaseSchedule", resolve));
    Reflect.set(window, "scheduleGate", gate);
  });
  await first.check.check();
  await expect.poll(first.calls).toHaveLength(1);
  const {scope} = (await first.calls())[0];
  const second = await reminderPanel(await context.newPage());
  await expect(second.check).toBeChecked();
  await second.check.uncheck();
  await expect(first.check).not.toBeChecked();
  const preference = () => page.evaluate(k => localStorage.getItem(k + ":windows"), scope);
  expect(await preference()).toBe("clear");
  expect(await second.calls()).toEqual([]);
  await page.evaluate(() => Reflect.get(window, "releaseSchedule")());
  await expect.poll(preference).toBeNull();
  await expect(first.panel.getByRole("status")).toHaveCount(0);
  await expect(second.panel.getByRole("status")).toHaveCount(0);
  expect((await first.calls()).map(call => call.times.length)).toEqual([1]);
  expect(await second.calls()).toEqual([{scope, times: []}]);
});

test("Windows alerts recover an abandoned opt-out without queuing behind its live owner", async ({page, context}) => {
  await page.clock.install();
  const first = await addAppointment(page);
  await first.check.check();
  await expect(first.panel.getByRole("status")).toContainText("1 scheduled");
  const {scope} = (await first.calls())[0];
  const preference = scope + ":windows";
  const other = await context.newPage();
  const second = await reminderPanel(other);
  await expect(second.panel.getByRole("status")).toContainText("1 scheduled");
  await other.evaluate(() => Reflect.set(window, "scheduleGate", new Promise<void>(() => {})));
  await second.check.uncheck();
  await expect.poll(async () => (await second.calls()).at(-1)?.times).toEqual([]);
  await expect(first.check).not.toBeChecked();
  await page.clock.fastForward(16000);
  const locks = () => page.evaluate(async key => {
    const {held, pending} = await navigator.locks.query();
    return [held, pending].map(list => list?.filter(l => l.name === key).length);
  }, preference);
  await expect.poll(locks).toEqual([1, 0]);
  expect(await first.calls()).toHaveLength(1);
  await other.close();
  await expect.poll(locks).toEqual([0, 0]);
  await page.clock.fastForward(16000);
  await expect.poll(async () => (await first.calls()).map(call => call.times.length)).toEqual([1, 0]);
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), preference)).toBeNull();
  await expect(first.panel.getByRole("status")).toHaveCount(0);
});

test("Windows retries a pending cancellation after restart even with unreadable reminders", async ({page}) => {
  const {panel, check, calls} = await addAppointment(page);
  await check.check();
  await expect(panel.getByRole("status")).toContainText("1 scheduled");
  await page.evaluate(() => Reflect.set(window,"failSchedule",true));
  await check.uncheck();
  await expect(panel.getByRole("alert")).toContainText("Windows");
  const {scope} = (await calls())[0];
  await page.evaluate(k => localStorage.setItem(k, "{"), scope);
  await page.reload();
  await expect.poll(calls).toEqual([{scope, times: []}]);
  await expect.poll(() => page.evaluate(k => localStorage.getItem(k + ":windows"), scope)).toBeNull();
  expect(await page.evaluate(k => localStorage.getItem(k), scope)).toBe("{");
});

test("a saved receipt never exposes Windows setup in a browser", async ({page}) => {
  await page.addInitScript(() => localStorage.setItem("kandinsky.updates.staged", JSON.stringify({tag:"v20.0.0", sha:"a".repeat(64)})));
  await home(page);
  await settings(page);
  await page.getByTestId("settings-nav-about").click();
  await expect(page.getByTestId("kandinsky-version")).toBeVisible();
  await expect(page.getByRole("region", {name:"Windows updates"})).toHaveCount(0);
  await expect(page.getByRole("button", {name:"Install update"})).toHaveCount(0);
});

test("Windows update checks reject drafts, compare numerically and link only to official stable releases", async ({page}) => {
  await windows(page);
  let queries = 0;
  let tag = "v1.10.0";
  let draft = true;
  await page.route("**/api/version", route => route.fulfill({ json:{version:"1.9.9",api:1,ui:"abc"} }));
  await page.route("https://api.github.com/repos/antimajorana/Kandinsky/releases/latest", route => {
    queries++;
    return route.fulfill({json:{tag_name:tag, draft, prerelease:false, html_url:"https://example.org",
      assets:[{name:"Kandinsky_" + tag.slice(1) + "_x64-setup.exe",size:1}]}});
  });
  await home(page);
  await settings(page);
  await page.getByTestId("settings-nav-about").click();
  const area = page.getByRole("region",{name:"Windows updates"});
  const check = area.getByRole("button",{name:"Check for updates"});
  await expect(check).toBeVisible();
  expect(queries).toBe(0);
  await check.click();
  await expect(area).toContainText("Couldn’t verify");
  draft = false;
  await check.click();
  await expect(area.getByRole("link")).toHaveAttribute("href","https://github.com/antimajorana/Kandinsky/releases/tag/v1.10.0");
  tag = "v1.9.1";
  await check.click();
  await expect(area).toContainText("No newer stable release");
  await area.getByRole("checkbox").check();
  await page.reload();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("kandinsky.updates.weekly"))).toBe("true");
  expect(queries).toBe(3);
});

test("weekly checks respect opt-out during startup and rate-limit unsuccessful attempts", async ({page}) => {
  await windows(page);
  await page.clock.install();
  let queries = 0;
  await page.route("https://api.github.com/repos/antimajorana/Kandinsky/releases/latest", route => {
    queries++;
    return route.fulfill({ status:503, body:"Offline" });
  });
  await home(page);
  const pref = "kandinsky.updates.weekly";
  await page.evaluate(key => localStorage.setItem(key, "true"), pref);
  let cancelled = false;
  await page.route("**/api/version", async route => {
    await page.evaluate(key => localStorage.removeItem(key), pref);
    await route.fulfill({json:{version:"1.0.0"}});
    cancelled = true;
  }, {times:1});
  await page.clock.fastForward(31000);
  await expect.poll(() => cancelled).toBe(true);
  await page.clock.fastForward(60000);
  expect(queries).toBe(0);
  await page.evaluate(key => localStorage.setItem(key, "true"), pref);
  await page.clock.fastForward(86400000);
  await expect.poll(() => queries).toBe(1);
  const last = () => page.evaluate(() => localStorage.getItem("kandinsky.updates.checked"));
  const first = await last();
  expect(first).toBeTruthy();
  await page.clock.fastForward(86400000);
  expect(await last()).toBe(first);
  await page.clock.fastForward(7 * 86400000);
  await expect.poll(() => queries).toBe(2);
});
