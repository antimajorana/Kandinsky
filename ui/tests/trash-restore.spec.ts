import { test, expect } from "@playwright/test";
import { formatTrashStamp, originalPath, splitTrashPath, trashSubtitle } from "../src/lib/trash-path";

// Regression tests for Trash listing and restore (K01, K02).
const H = { "x-kandinsky": "1" };

test("K01/K02 unit: originalPath strips timestamp folders including -1 and drawings-before-compact", () => {
  expect(originalPath(".kandinsky/trash/20261201-144243/notes/x.md")).toBe("notes/x.md");
  expect(originalPath(".kandinsky/trash/20261201-144243-1/notes/x.md")).toBe("notes/x.md");
  expect(originalPath(".kandinsky/trash/20261201-144243-drawings-before-compact/notes/x.md")).toBe("notes/x.md");
  expect(originalPath(".kandinsky/trash/20261201-144243/TEST note.md")).toBe("TEST note.md");
  expect(splitTrashPath(".kandinsky/trash/20261201-144243/notes/x.md")).toEqual({
    stamp: "20261201-144243",
    origPath: "notes/x.md",
  });
  expect(formatTrashStamp("20261201-144243")).toBe("1 Dec 14:42");
  expect(trashSubtitle("notes/x.md", "20261201-144243")).toBe("notes/ · 1 Dec 14:42");
});

test("K01/K02 e2e: Trash lists file names directly and restores root and nested files to original paths", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: "trash-root.md", text: "# Root trash test\n" } });
  await request.put("/api/file", { headers: H, data: { path: "notes/trash-nested.md", text: "# Nested trash test\n" } });
  expect((await request.post("/api/fs/trash?path=trash-root.md", { headers: H })).ok()).toBe(true);
  expect((await request.post("/api/fs/trash?path=notes/trash-nested.md", { headers: H })).ok()).toBe(true);

  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.getByTestId("sidebar").getByRole("button", { name: "Trash", exact: true }).click();
  const modal = page.getByTestId("trash-modal");
  await expect(modal).toBeVisible();

  // File names appear directly with no expand click and no raw timestamp folders
  const names = modal.locator(".item-name");
  await expect(names.filter({ hasText: "trash-root.md" })).toBeVisible();
  await expect(names.filter({ hasText: "trash-nested.md" })).toBeVisible();
  const allNames = await names.allInnerTexts();
  for (const name of allNames) {
    expect(name, "Trash must not show raw timestamp folder names").not.toMatch(/^\d{8}-\d{6}/);
  }
  await expect(modal.locator(".count")).toHaveText(String(allNames.length));

  // Restore both files
  await modal.locator(".trash-row", { hasText: "trash-root.md" }).first().getByRole("button", { name: "Restore" }).click();
  await expect.poll(async () => (await request.get("/api/file?path=trash-root.md", { headers: H })).status()).toBe(200);

  await modal.locator(".trash-row", { hasText: "trash-nested.md" }).first().getByRole("button", { name: "Restore" }).click();
  await expect.poll(async () => (await request.get("/api/file?path=notes/trash-nested.md", { headers: H })).status()).toBe(200);

  // No timestamp folder created at the vault root
  const rootEntries = (await (await request.get("/api/tree", { headers: H })).json()) as { name: string }[];
  for (const e of rootEntries) {
    expect(e.name, "no timestamp folder at vault root").not.toMatch(/^\d{8}-\d{6}/);
  }
});
