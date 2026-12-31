import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { runCommand } from "./open";

const openJournal = (page: Page) => page.locator("nav:visible").getByRole("button", {name:"Journal", exact:true}).click();
const headers = { "x-kandinsky": "1" };
const index = async (req: APIRequestContext): Promise<string[]> => (await req.get("/api/files", {headers})).json();
const read = async (req: APIRequestContext, path: string): Promise<string> =>
  (await (await req.get("/api/file", {headers, params:{path}})).json()).text;
const put = async (req: APIRequestContext, path: string, text: string) => {
  expect((await req.put("/api/file", {headers, data:{path,text}})).ok()).toBe(true);
};
const question = "research/notebooks/Daybook sample.md";
const folder = "research/journal/Daybook sample/";
const old = folder + "2026-03-19 08-41-00 Phase shift.md";

test.afterEach(async ({request}) => {
  for (const path of await index(request)) {
    if (path.startsWith(folder) || path.startsWith("research/notebooks/Daybook ")) {
      await request.post("/api/fs/trash", {headers, params:{path}});
    }
  }
});

test("a journal opens as a notebook and captures into the selected day without touching the dashboard", async ({page,request}) => {
  const text = "# Phase shift\n\n## Observation\nRead the results\n\n## Next steps\n- [ ] Repeat measurement\n\n~~~\n- [ ] Example\n~~~\n";
  await put(request,old,text);
  await page.goto("/");
  await openJournal(page);
  const book = page.getByTestId("daybook");
  const home = await read(request,"Home.page");
  await expect(book.getByLabel("Add a thought")).toBeVisible();
  const sidebar = page.getByTestId("sidebar");
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator(".phone-bar")).toBeVisible();
  await expect(sidebar).toBeHidden();
  await expect(page.getByRole("button",{name:"Page tools"})).toHaveCount(0);
  expect(await book.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.setViewportSize({width:1180,height:800});
  await expect(sidebar).toBeVisible();
  await book.getByRole("button", {name:"View latest entry"}).click();
  await expect(book.getByText("Phase shift")).toBeVisible();
  await expect(book.getByText("Example")).toHaveCount(0);
  const step = book.getByRole("checkbox", {name:"Repeat measurement"});
  await step.click();
  await expect(step).toBeChecked();
  expect(await read(request,old)).toBe(text.replace("[ ]","[x]"));
  await step.click();
  await expect(step).not.toBeChecked();
  expect(await read(request,old)).toBe(text);

  const thought = book.getByLabel("Add a thought");
  await thought.fill("Draft for the nineteenth");
  const dateButton = (date: string) => book.locator('[data-date="' + date + '"]');
  await dateButton("2026-03-19").press("PageUp");
  await expect(dateButton("2026-02-19")).toBeFocused();
  await page.keyboard.press("PageDown");
  await expect(dateButton("2026-03-19")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(dateButton("2026-03-18")).toBeFocused();
  await expect(thought).toHaveValue("Draft for the nineteenth");
  await page.keyboard.press("Enter");
  await expect(thought).toHaveValue("");
  await thought.fill("Changed the initial condition.");
  await book.getByLabel("Entry details").click();
  await book.getByLabel("Entry title").fill("Baseline");
  await book.getByLabel("Next steps").fill("Plot baseline");
  await book.getByLabel("Save thought").click();
  await expect(book.getByText("Plot baseline")).toBeVisible();
  const entry = (await index(request)).find(p => p.startsWith(folder+"2026-03-18 ") && p.endsWith(" Baseline.md"));
  expect(entry).toBeTruthy();
  expect(await read(request,entry!)).toContain("## Observation\nChanged the initial condition.");
  await book.getByLabel("Next day with entries").click();
  await expect(thought).toHaveValue("Draft for the nineteenth");
  await book.getByRole("button", {name:"Research entry"}).click();
  await expect(page.getByPlaceholder("All projects")).toHaveValue("Daybook sample");
  await expect(page.getByLabel("Date", {exact:true})).toHaveValue("2026-03-19");
  await page.getByRole("button", {name:"Notebooks", exact:true}).click();
  await expect(thought).toHaveValue("Draft for the nineteenth");
  await page.getByTestId("nav-home").click();
  await expect(page.getByTestId("capture").first()).toBeVisible();
  await page.reload();
  await openJournal(page);
  await expect(book.getByText("Phase shift")).toBeVisible();
  expect(await read(request,"Home.page")).toBe(home);
  await book.getByText("Phase shift").click();
  await expect(page.locator(".cm-content").first()).toContainText("Read the results");
});

test("a new question is a linked Markdown note, and the calendar fits a narrow screen", async ({page,request}) => {
  await page.setViewportSize({width:360,height:740});
  await page.goto("/");
  await expect(page.getByRole("button",{name:"Page tools"})).toBeVisible();
  await openJournal(page);
  const book = page.getByTestId("daybook");
  await expect(page.getByRole("button",{name:"Page tools"})).toHaveCount(0);
  await expect(book.getByRole("heading",{name:"Start your first notebook"})).toBeVisible();
  await book.getByRole("button",{name:"New notebook"}).click();
  const dialog = page.getByRole("dialog",{name:"New notebook"});
  await dialog.getByLabel("Notebook name").fill("Daybook sample");
  await dialog.getByRole("button",{name:"Research details (optional)"}).click();
  await dialog.getByLabel("Research question").fill("How does the speed change?");
  await dialog.getByLabel("Source").fill("FOCUS.md");
  await dialog.getByLabel("Next step").fill("Compare estimates");
  await dialog.getByRole("button",{name:"Create notebook"}).click();
  await expect(book.getByText("How does the speed change?")).toBeVisible();
  await expect(book.getByRole("button", {name:"New notebook"}).getByText("New notebook")).toBeVisible();
  expect(await read(request,question)).toContain("[[FOCUS]]");
  await book.getByLabel("Choose date").click();
  await book.getByLabel("Previous month").click();
  await book.locator(".days button").first().click();
  await expect(book.getByLabel("Notebook calendar")).not.toBeVisible();
  await book.getByLabel("Add a thought").fill("A small difference");
  await book.getByLabel("Add a thought").press("Enter");
  await expect(book.getByText("A small difference")).toBeVisible();
  await page.reload();
  await openJournal(page);
  await expect(book.getByText("A small difference")).toBeVisible();
  expect(await book.evaluate(el => el.scrollWidth <= el.clientWidth+1)).toBe(true);
  await book.getByRole("button",{name:/Source/}).click();
  await expect(page.locator(".cm-content").first()).toContainText("Finish the GW notes.");
});

test("a name is enough to start a notebook and cover changes follow the note", async ({page,request}) => {
  await page.goto("/");
  await openJournal(page);
  const book = page.getByTestId("daybook");
  await book.getByRole("button",{name:"New notebook"}).click();
  const create = page.getByRole("dialog",{name:"New notebook"});
  await create.getByLabel("Notebook name").fill("Daybook sample");
  await create.getByRole("button",{name:"Create notebook"}).click();
  const volume = book.getByRole("button",{name:"Daybook sample",exact:true});
  await expect(volume).toBeVisible();
  expect(await read(request,question)).not.toContain("## Question");

  const thought = book.getByRole("textbox",{name:"Add a thought"});
  const hint = book.getByText("adds a line",{exact:false});
  await expect(hint).toBeHidden();
  await thought.click();
  await expect(hint).toBeVisible();
  await thought.fill("First line");
  await thought.press("Shift+Enter");
  await thought.press("End");
  await thought.pressSequentially("Second line");
  await expect(thought).toHaveValue("First line\nSecond line");
  await thought.press("Enter");
  await expect(book.getByRole("button",{name:"First line"})).toBeVisible();
  await expect(book.locator(".moment p")).toHaveText("Second line");
  await thought.fill("A walk around the lake. Take the footbridge and follow the path along the water.");
  await thought.press("Enter");
  const walk = book.locator(".moment").filter({has: page.getByRole("button", {name: "A walk around the lake.", exact: true})});
  await expect(walk.locator("p")).toHaveText("Take the footbridge and follow the path along the water.");

  await book.getByRole("button",{name:"Edit notebook"}).click();
  const edit = page.getByRole("dialog",{name:"Edit notebook"});
  await edit.getByLabel("Cover design").selectOption("mosaic");
  await edit.getByLabel("Cover color").selectOption("gold");
  await edit.getByRole("button",{name:"Add a research question"}).click();
  await edit.getByLabel("Research question").fill("What did we learn?");
  await edit.getByRole("button",{name:"Save changes"}).click();
  await expect(volume.locator("[data-pattern=mosaic][data-color=gold]")).toBeVisible();
  await expect(book.getByRole("button",{name:"What did we learn?"})).toBeVisible();
  const saved = await read(request,question);
  expect(saved).toContain("notebook-color: gold");
  expect(saved).toContain("# Daybook sample");
  expect(saved).toContain("## Question\nWhat did we learn?");
  await page.reload();
  await openJournal(page);
  await expect(volume.locator("[data-pattern=mosaic][data-color=gold]")).toBeVisible();
});

test("custom Home layouts stay in front, with the whole shelf reachable through F1", async ({page,request}) => {
  await page.goto("/");
  await expect(page.getByTestId("capture").first()).toBeVisible();
  const home = await read(request,"Home.page");
  try {
    await put(request,"Home.page","title: My layout\nrows:\n  - [capture]\n");
    for (const id of ["A","B","C","D"]) await put(request,"research/notebooks/Daybook "+id+".md","# Daybook "+id+"\n\n## Question\nQuestion "+id+"?\n");
    await page.reload();
    await expect(page.getByText("My layout").last()).toBeVisible();
    await expect(page.getByTestId("daybook")).toHaveCount(0);
    await runCommand(page,"daybook","Daybook");
    await expect(page.getByTestId("daybook")).toBeVisible();
    await page.getByTestId("nav-research").click();
    await expect(page.getByTestId("daybook")).toHaveCount(1);
    const book = page.getByTestId("daybook");
    const cover = book.getByRole("button",{name:"Daybook B",exact:true}).locator("[data-pattern]");
    await expect(cover).toBeVisible();
    const pattern = await cover.getAttribute("data-pattern"), color = await cover.getAttribute("data-color");
    await put(request,"research/notebooks/Daybook 0.md","# Daybook 0\n");
    await expect(book.getByRole("button",{name:"Daybook 0",exact:true})).toBeVisible();
    await expect(cover).toHaveAttribute("data-pattern",pattern!);
    await expect(cover).toHaveAttribute("data-color",color!);
    await book.getByLabel("Next notebooks").click();
    await expect(book.getByText("Question C?")).toBeVisible();
    await book.getByLabel("Choose notebook").selectOption("Daybook D");
    await expect(book.getByText("Question D?")).toBeVisible();
    await book.getByLabel("Choose notebook").selectOption("Daybook A");
    await expect(book.getByText("Question A?")).toBeVisible();
  } finally { await put(request,"Home.page",home); }
});

test("thought drafts stay private across windows and resume only on request", async ({page,request,context}) => {
  await put(request,question,"# Daybook sample\n");
  await page.goto("/");
  await openJournal(page);
  const book = page.getByTestId("daybook");
  const thought = book.getByLabel("Add a thought");
  const notice = book.getByRole("group",{name:"Unsaved draft"});
  await thought.fill("First window, private");
  await book.getByLabel("Entry details").click();
  await book.getByLabel("Entry title").fill("Resume this");
  await book.getByLabel("Next steps").fill("Review privately");
  await expect(book.getByText("Draft saved on this device")).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("First window, private");

  const other = await context.newPage();
  await other.goto("/");
  await openJournal(other);
  const second = other.getByTestId("daybook");
  await second.getByLabel("Add a thought").fill("Second window");
  await expect(second.getByText("Draft saved on this device")).toBeVisible();
  await other.close();
  await page.reload();
  await openJournal(page);
  await expect(notice).toBeVisible();
  await expect(thought).toHaveValue("");
  await notice.getByRole("button",{name:"Discard",exact:true}).click();
  await notice.getByRole("button",{name:"Discard draft"}).click();
  await notice.getByRole("button",{name:"Resume"}).click();
  await expect(thought).toHaveValue("First window, private");
  await expect(book.getByLabel("Entry title")).toHaveValue("Resume this");
  await expect(book.getByLabel("Next steps")).toHaveValue("Review privately");
  expect((await index(request)).filter(path => path.startsWith(folder))).toEqual([]);
  await book.getByLabel("Save thought").click();
  await expect(book.getByText("Review privately")).toBeVisible();
  await page.reload();
  await openJournal(page);
  await expect(book.getByText("Review privately")).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test("blocked device storage keeps a thought editable without promising a copy", async ({page,request}) => {
  await put(request,question,"# Daybook sample\n");
  await page.addInitScript(() => Object.defineProperty(window,"indexedDB", {get() { throw new Error("blocked"); }}));
  await page.goto("/");
  await openJournal(page);
  const book = page.getByTestId("daybook");
  await book.getByLabel("Add a thought").fill("Save by hand");
  await expect(book.getByText(/Draft recovery is unavailable/)).toBeVisible();
  await expect(book.getByText("Draft saved on this device")).toHaveCount(0);
  await book.getByLabel("Save thought").click();
  await expect(book.getByRole("button", {name:"Save by hand"})).toBeVisible();
});
