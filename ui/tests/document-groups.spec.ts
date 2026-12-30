import { test, expect } from "@playwright/test";
import { openFile } from "./open";

test("group tabs, restore the layout and reopen a closed note", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page,"hubbard.md");
  await openFile(page,"journal.md");
  const tab = (name:string) => page.locator(".document-group .dv-tab").filter({hasText:name}).first();
  const group = async (name:string) => {
    await tab(name).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Tab group…" }).click();
    await expect(page.getByTestId("palette").getByRole("textbox")).toBeFocused();
  };
  await group("journal");
  await page.keyboard.type("My project");
  await page.getByTestId("palette").getByText(/Create group/).click();
  const chip = page.locator(".document-group").getByText("My project", { exact:true });
  await expect(chip).toBeVisible();
  await group("hubbard");
  await page.getByTestId("palette").getByText("My project", {exact:true}).click();
  await expect(page.getByTestId("palette")).toBeHidden();
  await expect.poll(() => page.evaluate(() => Object.keys(sessionStorage).some(k => k.startsWith("kandinsky.layout.window") && (sessionStorage.getItem(k) ?? "").includes("My project")))).toBe(true);
  await page.reload();
  await expect(chip).toBeVisible();
  await group("hubbard");
  await page.getByTestId("palette").getByText("Ungroup tabs", {exact:true}).click();
  await expect(chip).toHaveCount(0);
  await tab("journal").click({button:"middle"});
  await expect(tab("journal")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+t");
  await expect(tab("journal")).toHaveAttribute("aria-selected","true");
});
