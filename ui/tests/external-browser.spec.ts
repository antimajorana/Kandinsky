import { test, expect, type Page } from "@playwright/test";

const H = { "x-kandinsky": "1" };
test("the test server cannot discover or start desktop applications by name", async ({ request }) => {
  const post = (browser: string) => request.post("/api/open-outside", { headers: H, data: { browser, url: "https://example.org/" } });
  expect((await request.get("/api/open-outside", { headers: H })).status()).toBe(403);
  expect((await post("vivaldi")).status()).toBe(403);
  expect((await post("unlisted.exe")).ok()).toBe(false);
});

async function desktop(page: Page) {
  const launches: { browser?: string; url: string }[] = [];
  await page.addInitScript(() => {
    Object.assign(window, { __kandinskyDesktop: true, __kandinskyFramesAnything: true });
  });
  await page.route("https://*.example.org/**", (r) => r.fulfill({ contentType: "text/html", body: "<p>Example site</p>" }));
  await page.route("**/api/open-outside", async (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: ["vivaldi", "firefox", "unlisted.exe"] });
    const data = r.request().postDataJSON();
    launches.push(data);
    return r.fulfill({ status: data.browser === "firefox" ? 500 : 204 });
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  return launches;
}

const handoff = (page: Page, url: string) => page.evaluate((address) => {
  (window as unknown as { __kandinskyOpenWeb(url: string): void }).__kandinskyOpenWeb(address);
}, url);

test("remember a browser for one exact host and remove the preference in settings", async ({ page }) => {
  const launches = await desktop(page);
  const url = "https://reading.example.org/chapter?part=4#notes";
  await handoff(page, url);
  await page.getByRole("button", { name: "Open in the browser" }).click();
  const picker = page.getByRole("dialog", { name: "Open in browser" });
  await expect(picker.getByRole("button", { name: "Vivaldi" })).toBeVisible();
  await expect(picker.getByText("unlisted.exe")).toHaveCount(0);
  await picker.getByRole("checkbox").check();
  await picker.getByRole("button", { name: "Vivaldi" }).click();
  await expect(picker).toHaveCount(0);
  expect(launches).toEqual([{ url, browser: "vivaldi" }]);
  const next = "https://reading.example.org/next";
  await handoff(page, next);
  await expect.poll(() => launches[1]).toEqual({ url: next, browser: "vivaldi" });
  await handoff(page, "https://other.example.org/");
  await expect(page.getByRole("textbox", { name: "Address" }).first()).toHaveValue("https://other.example.org/");
  expect(launches).toHaveLength(2);
  await page.keyboard.press("Meta+,");
  await page.getByRole("navigation", { name: "Settings pages" }).getByRole("button", { name: /^Files & Links/ }).click();
  const forget = page.getByRole("button", { name: "Forget browser for reading.example.org" });
  await forget.click();
  await expect(forget).toHaveCount(0);
  await handoff(page, next);
  await expect(page.getByRole("textbox", { name: "Address" }).first()).toHaveValue(next);
  expect(launches).toHaveLength(2);
});

test("an unsuccessful browser launch does not create a rule", async ({ page }) => {
  const launches = await desktop(page);
  const url = "https://books.example.org/book";
  await handoff(page, url);
  await page.getByRole("button", { name: "Open in the browser" }).click();
  const picker = page.getByRole("dialog", { name: "Open in browser" });
  await picker.getByRole("checkbox").check();
  await picker.getByRole("button", { name: "Firefox" }).click();
  await expect(picker.getByRole("alert")).toContainText("Could not open Firefox");
  await picker.getByRole("button", { name: "Close" }).click();
  await handoff(page, "https://books.example.org/another");
  await expect(page.getByRole("textbox", { name: "Address" }).first()).toHaveValue("https://books.example.org/another");
  expect(launches).toEqual([{ browser: "firefox", url }]);
});
