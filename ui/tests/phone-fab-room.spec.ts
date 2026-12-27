import { test, expect } from "@playwright/test";

// New stays in the header and the last line of a long page can scroll right down to the navigation bar.
test.use({ viewport: { width: 400, height: 760 }, hasTouch: true });

test("a long Home uses the space between the phone bars", async ({ page, request }) => {
  const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const lines = Array.from({ length: 40 }, (_, i) => `- 09:${String(i).padStart(2, "0")} capture number ${i + 1}`);
  await request.put("/api/file", { headers: { "x-kandinsky": "1" }, data: { path: `log/${day}.md`, text: `# ${day}\n\n${lines.join("\n")}\n` } });
  await page.goto("/");
  const add = page.locator(".phone-top").getByRole("button", { name: "New…" });
  await expect(add).toBeVisible();
  const line = page.getByText("capture number 40");
  await expect(line).toBeAttached();
  await line.scrollIntoViewIfNeeded();
  await expect(line).toBeInViewport();
  const bounds = await line.boundingBox();
  const bottom = await page.locator(".phone-bar").boundingBox();
  const top = await add.boundingBox();
  expect(bounds!.y).toBeGreaterThanOrEqual(top!.y + top!.height);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(bottom!.y + 1);
  const pane = await page.locator(".page-scroll:visible, .today.scroll:visible").first().boundingBox();
  expect(Math.abs(pane!.y + pane!.height - bottom!.y)).toBeLessThan(3);
});
