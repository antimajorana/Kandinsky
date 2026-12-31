import { test, expect } from "@playwright/test";

const headers = { "x-kandinsky": "1" };
const prompts = "research/daybook-prompts.json";
const note = "research/journal/Daybook recurring/2026-03-19 08-41-00 Example.md";

test("recurring prompts match days, fill drafts, and reject concurrent edits", async ({ page, request }) => {
  const previous = await request.get("/api/file", { headers, params: { path: prompts } });
  const original = previous.ok() ? (await previous.json()).text as string : null;
  const put = (path: string, text: string) => request.put("/api/file", { headers, data: { path, text } });
  try {
    await put(prompts, "[]\n");
    await put(note, "# Example\n\n## Observation\nExample note\n");
    await page.goto("/");
    await page.getByTestId("nav-research").click();
    const book = page.getByTestId("daybook");
    await book.getByRole("button", { name: "Daybook recurring", exact: true }).click();
    await book.getByRole("button", { name: "View latest entry" }).click();
    await book.getByRole("button", { name: "Recurring prompts" }).click();
    await book.getByRole("button", { name: "Add prompt" }).click();
    await book.getByLabel("Prompt title").fill("Weekly review");
    await book.getByLabel("Template text").fill("What did I learn?");
    await book.getByLabel("Repeat").selectOption("weekly");
    await book.getByLabel("Start date").fill("2026-03-19");
    await book.getByRole("button", { name: "Save prompt" }).click();
    const due = book.getByLabel("Prompts for this day");
    await expect(due.getByRole("button", { name: "Weekly review" })).toBeVisible();
    await book.locator('[data-date="2026-03-18"]').click();
    await expect(book.getByLabel("Prompts for this day")).toHaveCount(0);
    await book.locator('[data-date="2026-03-19"]').click();
    await due.getByRole("button", { name: "Weekly review" }).click();
    const draft = book.getByLabel("Add a thought");
    await expect(draft).toHaveValue("What did I learn?");
    await draft.press("Enter");
    await expect(draft).toHaveValue("What did I learn?\n");
    await book.getByLabel("Save thought").click();
    await expect(draft).toHaveValue("");
    await expect(book.getByText("Weekly review", { exact: true }).first()).toBeVisible();
    await page.reload();
    await page.getByTestId("nav-research").click();
    await expect(book.getByLabel("Prompts for this day").getByRole("button", { name: "Weekly review" })).toBeVisible();
    await book.getByRole("button", { name: "Recurring prompts" }).click();
    await book.getByRole("button", { name: "Edit Weekly review" }).click();
    await book.getByLabel("Prompt title").fill("Changed locally");
    await put(prompts, "[]\n");
    await book.getByRole("button", { name: "Save prompt" }).click();
    await expect(book.getByRole("alert")).toContainText("changed on disk");
    expect((await (await request.get("/api/file", { headers, params: { path: prompts } })).json()).text).toBe("[]\n");
  } finally {
    const paths = await (await request.get("/api/files", { headers })).json() as string[];
    for (const path of paths.filter((p) => p.startsWith("research/journal/Daybook recurring/")))
      await request.post("/api/fs/trash", { headers, params: { path } });
    if (original === null) await request.post("/api/fs/trash", { headers, params: { path: prompts } });
    else await put(prompts, original);
  }
});
