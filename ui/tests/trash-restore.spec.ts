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

test("K01/K02 e2e: same-second trashes stay separate, trashed folders expand, and conflicts get ' (restored)'", async ({ page, request }) => {
  await request.put("/api/file", { headers: H, data: { path: "notes/same-a.md", text: "# A\n" } });
  await request.put("/api/file", { headers: H, data: { path: "notes/same-b.md", text: "# B\n" } });
  await request.put("/api/file", { headers: H, data: { path: "notes/trash-dir/one.md", text: "# One\n" } });
  await request.put("/api/file", { headers: H, data: { path: "notes/trash-dir/two.md", text: "# Two\n" } });
  await request.put("/api/file", { headers: H, data: { path: "notes/trash-dup.md", text: "# Original\n" } });

  // Trash two notes from notes/ back-to-back (same second), a multi-file folder, and a file whose path is later recreated
  expect((await request.post("/api/fs/trash?path=notes/same-a.md", { headers: H })).ok()).toBe(true);
  expect((await request.post("/api/fs/trash?path=notes/same-b.md", { headers: H })).ok()).toBe(true);
  expect((await request.post("/api/fs/trash?path=notes/trash-dir", { headers: H })).ok()).toBe(true);
  expect((await request.post("/api/fs/trash?path=notes/trash-dup.md", { headers: H })).ok()).toBe(true);
  await request.put("/api/file", { headers: H, data: { path: "notes/trash-dup.md", text: "# Replacement\n" } });

  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.getByTestId("sidebar").getByRole("button", { name: "Trash", exact: true }).click();
  const modal = page.getByTestId("trash-modal");
  await expect(modal).toBeVisible();

  const names = modal.locator(".item-name");
  await expect(names.filter({ hasText: "same-a.md" })).toBeVisible();
  await expect(names.filter({ hasText: "same-b.md" })).toBeVisible();
  await expect(names.filter({ hasText: "trash-dir" })).toBeVisible();
  await expect(names.filter({ hasText: "trash-dup.md" })).toBeVisible();

  // Trashed multi-file folder expands to show its children
  await modal.locator(".trash-row", { hasText: "trash-dir" }).first().locator(".dir-btn").click();
  await expect(names.filter({ hasText: "one.md" })).toBeVisible();
  await expect(names.filter({ hasText: "two.md" })).toBeVisible();

  // Restore same-second notes back to notes/ (never notes (restored)/)
  await modal.locator(".trash-row", { hasText: "same-a.md" }).first().getByRole("button", { name: "Restore" }).click();
  await expect.poll(async () => (await request.get("/api/file?path=notes/same-a.md", { headers: H })).status()).toBe(200);
  await modal.locator(".trash-row", { hasText: "same-b.md" }).first().getByRole("button", { name: "Restore" }).click();
  await expect.poll(async () => (await request.get("/api/file?path=notes/same-b.md", { headers: H })).status()).toBe(200);
  expect((await request.get("/api/tree?path=notes%20(restored)", { headers: H })).status()).not.toBe(200);

  // Restore folder and conflicting file
  await modal.locator(".trash-row", { hasText: "trash-dir" }).first().getByRole("button", { name: "Restore" }).click();
  await expect.poll(async () => (await request.get("/api/file?path=notes/trash-dir/one.md", { headers: H })).status()).toBe(200);
  await modal.locator(".trash-row", { hasText: "trash-dup.md" }).first().getByRole("button", { name: "Restore" }).click();
  await expect.poll(async () => (await request.get("/api/file?path=notes/trash-dup%20(restored).md", { headers: H })).status()).toBe(200);
});
