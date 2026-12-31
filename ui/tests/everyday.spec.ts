import { expect, test, type APIRequestContext } from "@playwright/test";
import { openFile, runCommand } from "./open";

const headers = { "x-kandinsky": "1" };
const log = "log/2021-08-03.md";
const note = "notes/Walk plan.md";
const moved = "notes/Walks/Walk plan.md";
const loose = "Loose picnic list.md";
async function put(request: APIRequestContext, path: string, text: string) {
  expect((await request.put("/api/file", { headers, data: { path, text } })).ok()).toBe(true);
}
async function read(request: APIRequestContext, path: string): Promise<string> {
  const response = await request.get("/api/file", { headers, params: { path } });
  return response.ok() ? (await response.json()).text : "";
}

test.afterEach(async ({ request }) => {
  for (const path of [note, moved, loose, log]) await request.post("/api/fs/trash", { headers, params: { path } });
});

test("personal starters keep the usual filing rules and a word goal belongs to one note", async ({ page, request }) => {
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.getByTestId("sidebar").getByRole("button", { name: "New note", exact: true }).click();
  const prompt = page.getByRole("dialog", { name: "New note" });
  const starter = prompt.getByRole("combobox", { name: "Start with" });
  await expect(starter.locator("option")).toHaveText(["Default", "Meeting notes", "Travel plan", "Expenses", "Project plan", "Reading notes"]);
  await starter.selectOption({ label: "Travel plan" });
  await prompt.getByRole("textbox").fill("Walk plan");
  await prompt.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.locator(`.live-cm[data-note="${note}"] .cm-content`)).toBeEditable();
  const original = await read(request, note);
  expect(original).toContain("date:");
  expect(original).toContain("## Itinerary");
  expect(original).toContain("## Packing list");

  const progress = page.getByRole("button", { name: "Writing progress", exact: true });
  await progress.click();
  const panel = page.getByRole("dialog", { name: "Writing progress" });
  await panel.getByRole("spinbutton").fill("1");
  await panel.getByRole("button", { name: "Save goal" }).click();
  await expect(progress).toHaveText("100%");
  await openFile(page, "hubbard.md");
  await expect(page.locator('.live-cm[data-note="notes/hubbard.md"]')).toBeVisible();
  await expect(progress).not.toContainText("%");
  await page.reload();
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, note);
  await expect(progress).toHaveText("100%");
  await progress.click();
  await expect(panel).toContainText("Goal reached");
  await expect(panel).toContainText(/\d+ created · \d+ edited/);
  await panel.getByRole("button", { name: "Clear goal" }).click();
  await expect(progress).not.toContainText("%");
  expect(await read(request, note)).toBe(original);
});

test("Inbox finds loose notes without treating them as captures and filters captured links", async ({ page, request }) => {
  await put(request, note, "# Countryside\n");
  await put(request, loose, "# Sandwiches\n");
  await put(request, log, "## Log\n- 09:00 Plan the route\n- 09:01 https://example.org/routes\n");
  await page.goto("/");
  await page.locator(".welcome").getByRole("button", { name: "Inbox", exact: true }).click();
  const inbox = page.getByTestId("captures");
  await expect(inbox.getByText("Plan the route")).toBeVisible();
  await inbox.getByRole("tab", { name: /Links/ }).click();
  await expect(inbox.getByText("Plan the route")).toHaveCount(0);
  await expect(inbox.getByText("https://example.org/routes")).toBeVisible();
  await inbox.getByText("Loose notes", { exact: true }).click();
  const filter = inbox.getByRole("searchbox", { name: "Filter loose notes" });
  await filter.fill("Loose picnic list");
  await expect(inbox.getByTitle(loose)).toBeVisible();
  await filter.fill("Walk plan");
  await inbox.getByRole("button", { name: "Move " + note, exact: true }).click();
  await inbox.getByLabel("Destination folder").fill("notes/Walks");
  await inbox.getByRole("button", { name: "Move file", exact: true }).click();
  await expect.poll(() => read(request, moved)).toBe("# Countryside\n");
  await expect(inbox.getByTitle(note)).toHaveCount(0);
  expect(await read(request, loose)).toBe("# Sandwiches\n");
  expect(await read(request, log)).toContain("Plan the route");
});

test("Home shows the last note position and reopens a saved search", async ({ page, request }) => {
  await put(request, note, "# Walk plan\n\nTake binoculars\n\nFind a bridge.\n");
  await page.goto("/");
  await openFile(page, note);
  const editor = page.locator(`.live-cm[data-note="${note}"] .cm-content`);
  await editor.getByText("Find a bridge.").click();
  await page.getByTestId("nav-home").click();
  const home = page.locator(".welcome");
  const recent = home.getByRole("button", { name: /Walk plan/ });
  await expect(recent).toContainText("Line 5");
  await recent.click();
  await expect(editor.locator(".cm-activeLine")).toContainText("Find a bridge.");

  await page.keyboard.press("Control+Shift+F");
  const pane = page.locator(".search-pane");
  const input = pane.getByLabel("Search", { exact: true });
  await input.fill("binoculars");
  await pane.getByRole("button", { name: "Save search" }).click();
  await expect(pane.getByRole("button", { name: "Remove saved search" })).toBeVisible();
  await input.fill("");
  await page.getByTestId("nav-home").click();
  await home.getByRole("button", { name: "Saved searches" }).click();
  await page.getByTestId("palette").getByText("binoculars", { exact: true }).click();
  await expect(input).toHaveValue("binoculars");
  await input.fill("");
  await runCommand(page, ">Saved searches", "Saved searches…");
  await page.getByTestId("palette").getByText("binoculars", { exact: true }).click();
  await expect(input).toHaveValue("binoculars");
  await pane.getByRole("button", { name: "Remove saved search" }).click();
});
