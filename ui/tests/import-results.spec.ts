import { test, expect } from "@playwright/test";
import { runCommand } from "./open";

test("the import report distinguishes repeated imports from conflicts and keeps the local note", async ({page, request}) => {
  const target = "import-results-fixture";
  const headers = { "x-kandinsky": "1" };
  try {
    await page.goto("/");
    await page.getByText("Finish the GW notes.").waitFor();
    await runCommand(page, "Import Notes", "Import Notes");
    const modal = page.getByTestId("import-notes-modal");
    await modal.getByRole("button", {name: /Obsidian vault/}).click();
    await modal.getByTestId("import-target-dir").fill(target);
    const report = modal.getByTestId("import-report");
    const submit = async (text: string) => {
      await modal.getByTestId("import-file-input").setInputFiles({
        name: "Plan.md", mimeType: "text/markdown", buffer: Buffer.from(text),
      });
      await modal.getByRole("button", {name: "Start import"}).click();
      await expect(report).toBeFocused();
    };
    await submit("Original");
    await expect(report).toHaveAccessibleName("Import complete");
    await expect(report).toContainText("Attachments in original folders");
    await expect(report.getByTestId("import-open-btn")).toBeVisible();

    await submit("Original");
    await expect(report).toHaveAccessibleName("No new files");
    await expect(report.getByTestId("import-open-btn")).toHaveCount(0);

    await submit("Incoming change");
    await expect(report).toHaveAccessibleName("Import needs review");
    await expect(report.getByRole("list", {name: "Import warnings"})).toContainText("Conflict: kept existing " + target + "/Plan.md");
    const current = await request.get("/api/file", {headers, params: {path: target + "/Plan.md"}});
    expect((await current.json()).text).toBe("Original");
  } finally {
    await request.post("/api/fs/trash", {headers, params: {path: target}});
  }
});
