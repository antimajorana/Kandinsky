import { test, expect } from "@playwright/test";
import { openFile } from "./open";

// Ephemeral suggestions (docs/guides/MALLEABLE.md R4): a section with dated tasks offers a calendar; nothing is
// inserted until the user accepts, and the offer leaves with the caret.
const H = { "x-kandinsky": "1" };

test("opening more Markdown editors reuses the suggestion stylesheet", async ({ page, request }) => {
  const dir = "suggestion-styles";
  const count = () => page.evaluate(() => Array.from(document.querySelectorAll("style"))
    .reduce((n, node) => n + (node.textContent?.match(/\.kandinsky-suggest\b/g)?.length ?? 0), 0));
  try {
    const files = ["alpha", "bravo", "charlie"].map(name => `zz-style-${name}.md`);
    for (const name of files) {
      await request.put("/api/file", {headers: H, data: {path: dir + "/" + name, text: "# Style check\n"}});
    }
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    let first = 0;
    for (const name of files) {
      await openFile(page, name);
      await expect(page.locator(`.live-cm[data-note="${dir}/${name}"] .cm-content`)).toBeVisible();
      if (!first) {
        first = await count();
        expect(first).toBeGreaterThan(0);
      } else expect(await count()).toBe(first);
    }
  } finally {
    await request.post("/api/fs/trash", {headers: H, params: {path: dir}});
  }
});

test("a section of dated tasks offers a calendar; accepting inserts a concrete view block", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: "notes/zz-plan.md", text: "# Plan\n\n## This week\n- [ ] Draft intro 📅 2026-10-12\n- [ ] Send figures 📅 2026-10-14\n\n## Ideas\nnothing dated here\n" } });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, "zz-plan.md");
  const offer = page.locator(".kandinsky-suggest");
  await page.locator(".cm-line", { hasText: "nothing dated here" }).click();
  await page.waitForTimeout(700);
  await expect(offer).toHaveCount(0); // not in a section without dated tasks
  await page.locator(".cm-line", { hasText: "Send figures" }).click();
  await expect(offer).toContainText("Show these 2 dated tasks as a calendar");
  expect((await (await request.get("/api/file?path=notes/zz-plan.md", { headers: H })).json()).text).not.toContain("```view"); // only offered
  await offer.getByRole("button").click();
  await expect(page.locator(".cm-content .kandinsky-view-calendar")).toBeVisible();
  await expect.poll(async () => (await (await request.get("/api/file?path=notes/zz-plan.md", { headers: H })).json()).text).toContain("```view\ntype: calendar\nfrom: section\n```");
  await request.put("/api/file", { headers: H, data: { path: "notes/zz-plan.md", text: "" } });
});
