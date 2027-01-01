import {test, expect, type Page} from "@playwright/test";
const headers={"x-kandinsky":"1"};
async function put(page:Page,path:string,text:string) {
  expect((await page.request.put("/api/file",{headers,data:{path,text}})).ok()).toBeTruthy();
}
async function read(page:Page,path:string):Promise<string> {
  return (await (await page.request.get("/api/file",{headers,params:{path}})).json()).text;
}
async function research(page:Page) {
  await page.goto("/");
  await page.getByTestId("nav-research").click();
  return page.locator('[data-tool="journal"]');
}
async function more(page:Page,name:string) {
  await page.getByRole("button",{name:"More tools"}).click();
  await page.getByRole("menuitem",{name,exact:true}).click();
}
async function writing(page:Page,enabled=true) {
  await more(page,"Extensions");
  const toggle=page.getByRole("switch",{name:"Plugin Manuscripts & citations"});
  await toggle.waitFor();
  if (await toggle.getAttribute("aria-checked") !== String(enabled)) await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", String(enabled));
  await expect(page.getByTestId("apps").getByRole("button",{name:"Manuscripts",exact:true})).toHaveCount(enabled?1:0);
}
async function citations(page:Page) {
  await page.goto("/");
  await writing(page);
  await more(page,"Citations");
  return page.locator('[data-tool="citations"]');
}

test("journal is independent and plugin activation survives reload",async({page})=>{
  const pane=await research(page);
  await expect(pane.getByRole("heading",{name:"Journal"})).toBeVisible();
  await expect(pane.getByText("Manuscripts",{exact:true})).toHaveCount(0);
  await expect(page.getByTestId("apps").getByRole("button",{name:"Manuscripts",exact:true})).toHaveCount(0);
  await writing(page);
  await page.reload();
  await page.getByTestId("apps").getByRole("button",{name:"Manuscripts"}).click();
  await expect(page.getByLabel("Manuscript title")).toBeVisible();
  await writing(page,false);
  await expect(page.getByLabel("Manuscript title")).toHaveCount(0);
  await page.getByTestId("nav-research").click();
  await expect(pane.getByRole("button",{name:"Research entry"})).toBeVisible();
});

test.afterEach(async({request})=>{
  const {config}=await (await request.get("/api/config",{headers})).json();
  if(config.plugins.opt_in?.includes("manuscripts")){
    config.plugins.opt_in = config.plugins.opt_in.filter((id:string)=>id !== "manuscripts");
    await request.put("/api/config",{headers,data:config});
  }
});

test("a delayed research entry save preserves newer edits", async ({page}) => {
  const pane = await research(page);
  await pane.getByRole("button", {name:"Research entry"}).click();
  await pane.getByPlaceholder("All projects").fill("Journal save test");
  await pane.getByLabel("Entry title").fill("First version");
  const body = pane.getByLabel("Notes", {exact:true});
  await body.fill("First observation");
  let resume!: () => void;
  const held = new Promise<void>(resolve => { resume = resolve; });
  let path = "";
  await page.route("**/api/file", async route => {
    if (route.request().method() !== "PUT" || !route.request().postDataJSON().path.includes("/Journal save test/")) return route.continue();
    path = route.request().postDataJSON().path;
    await held;
    await route.continue();
  });
  try {
    await pane.getByText("Save entry").click();
    await expect.poll(() => path).not.toBe("");
    await body.fill("Newer observation");
    resume();
    await expect(pane.getByText(/Newer edits are still in the form/)).toBeVisible();
    await expect(body).toHaveValue("Newer observation");
    expect(await read(page, path)).toContain("First observation");
  } finally {
    resume();
    if (path) await page.request.post("/api/fs/trash", {headers, params:{path}});
  }
});

test("journal and manuscript use real linked notes and frozen revisions",async({page})=>{
  await put(page,"checks/Introduction.md","# Introduction\n\nA measurable prediction.\n");
  let pane=await research(page);
  await pane.getByRole("button",{name:"Research entry"}).click();
  await pane.getByPlaceholder("All projects").fill("Test project");
  await pane.getByLabel("Entry title").fill("First run");
  await pane.getByLabel("Notes",{exact:true}).fill("Trial results");
  await pane.getByLabel("Next steps").fill("Repeat");
  await pane.getByText("Save entry").click();
  await expect(pane.getByText("Open entry")).toBeVisible();
  const files:string[]=await (await page.request.get("/api/files",{headers})).json();
  const entry=files.find(f=>f.includes("Test project/")&&f.endsWith("First run.md"));
  expect(await read(page,entry!)).toContain("- [ ] Repeat");
  await page.request.post("/api/fs/trash", { headers, params:{path:entry!} });
  await writing(page);
  await page.getByTestId("apps").getByRole("button",{name:"Manuscripts"}).click();
  pane=page.locator('[data-tool="manuscripts"]');
  await pane.getByLabel("Manuscript title").fill("Test paper");
  await pane.getByText("Create manuscript").click();
  await pane.getByLabel("Section note").fill("checks/Introduction.md");
  await pane.getByText("+ Add section").click();
  await expect(pane.getByText("Unlink")).toBeVisible();
  expect(await read(page,"research/manuscripts/Test project/Test paper.md")).toContain("![[checks/Introduction]]");
  await pane.getByText("Check draft").click();
  await pane.getByText("Review compiled Markdown").click();
  await expect(pane.locator("pre")).toContainText("A measurable prediction.");
  await pane.getByText("Save revision").click();
  await expect(pane.getByText("Revision saved")).toBeVisible();
});

test("vault check repairs an exact link and preserves its alias, anchor and code",async({page})=>{
  const before="[[MissingZZ#Laws|See]]\n\n`[[MissingZZ#Laws|See]]`\n";
  await put(page,"audit-check.md",before);
  await put(page,"destinations/ZZ.md","# Laws\n");
  await page.goto("/");
  await more(page,"Vault health");
  const pane=page.locator('[data-tool="vault"]');
  await pane.getByText("Scan vault",{exact:true}).click();
  await pane.getByLabel("Filter report").fill("MissingZZ");
  const row=pane.locator(".item").filter({hasText:"audit-check.md"});
  await row.getByText("Retarget").click();
  await pane.getByLabel("Destination file").fill("destinations/ZZ.md");
  await pane.getByText("Preview repair").click();
  await pane.getByText("Confirm 1 replacement").click();
  await expect.poll(()=>read(page,"audit-check.md")).toBe(before.replace("MissingZZ","destinations/ZZ"));
});

test("explicit lookups save observed arXiv versions and suggest citing papers",async({page})=>{
  let version=1;
  await page.route("**/api/plugins/catalog-papers/helper",route=>{
    const body=route.request().postDataJSON();
    if(body.method!=="citation_lookup") return route.continue();
    const record={id:"2101.12345",title:"Sample preprint",authors:["A. Example"],date:"2026-03-05",edge:"revision",arxiv:"2101.12345",version:"v"+version++};
    return route.fulfill({json:body.params.kind==="network"?[
      {id:"W12",title:"Focal work",authors:[],edge:"seed"},
      {id:"W22",title:"New result",authors:[],edge:"citing"}]:[record]});
  });
  const pane=await citations(page);
  await expect(pane.getByLabel("Lookup type")).toBeVisible();
  expect(version).toBe(1);
  await pane.getByLabel("Lookup type").selectOption("revision");
  await pane.getByLabel("Paper identifier").fill("2101.12345");
  await pane.getByText("Look up",{exact:true}).click();
  await expect(pane.getByText("v1 ·",{exact:false})).toBeVisible();
  await page.waitForTimeout(3200); // arXiv's minimum interval
  await pane.getByText("Look up",{exact:true}).click();
  await expect(pane.getByText("Observed versions · 2")).toBeVisible();
  await pane.getByLabel("Lookup type").selectOption("network");
  await pane.getByLabel("Paper identifier").fill("W12");
  await pane.getByText("Look up",{exact:true}).click();
  await expect(pane.getByText("Cites W12")).toBeVisible();
  await expect.poll(()=>read(page,".kandinsky/research/versions.json")).toContain("v2");
});

test("Base form, validation, rectangular paste, guarded undo",async({page})=>{
  const path="db/ResearchRows.base";
  await put(page,path,'filters: \'file.inFolder("trials")\'\nviews:\n  - type: table\n    name: ResearchRows\n    order: [file.name, phase, score]\n');
  for(const name of ["A","B"]) await put(page,"trials/"+name+".md","---\nphase: open\n---\nOriginal\n");
  await page.goto("/");
  await page.getByTestId("nav-research").waitFor();
  await page.keyboard.press("Control+p");
  const palette=page.getByTestId("palette");
  await palette.getByRole("textbox").fill("ResearchRows.base");
  await palette.locator(".item.sel").filter({hasText:"ResearchRows"}).first().click();
  await page.locator(".base-pane").getByRole("button", { name: "View options" }).click();
  await page.getByRole("menuitem", { name: "Base tools…" }).click();
  await page.getByRole("menuitem", { name: "Data tools…" }).click();
  const dialog=page.locator(".tools-body");
  await dialog.getByText("Form",{exact:true}).click();
  await dialog.getByText("+ Add field").click();
  await dialog.getByLabel("Property key").fill("score");
  await dialog.getByLabel("Field type").selectOption("number");
  await dialog.getByLabel("Required").check();
  await dialog.getByText("Save form").click();
  await expect(dialog).toHaveCount(0);
  const invalid=await page.request.put("/api/property",{headers,data:{path:"trials/A.md",base:path,key:"score",text:"invalid",list:false,value:"invalid"}});
  expect(invalid.status()).toBe(400);
  expect(await read(page,"trials/A.md")).not.toContain("score");
  await page.locator(".base-pane").getByRole("button", { name: "View options" }).click();
  await page.getByRole("menuitem", { name: "Base tools…" }).click();
  await page.getByRole("menuitem", { name: "Data tools…" }).click();
  await dialog.getByText("Validation",{exact:true}).click();
  await dialog.getByText("Validate view").click();
  await expect(dialog.getByText("2 rows checked · 2 with issues")).toBeVisible();
  await dialog.getByText("Bulk edit").click();
  await dialog.getByText("Select visible").click();
  await dialog.getByLabel("Mode").selectOption("paste");
  await dialog.getByLabel("Properties").fill("phase,score");
  await dialog.locator("textarea").fill("complete\t8\ncomplete\t9");
  await dialog.getByText("Preview changes").click();
  await dialog.getByText("Apply 2 changes").click();
  await expect(dialog.getByText("2 rows updated.")).toBeVisible();
  expect(await read(page,"trials/A.md")).toContain("phase: complete");
  await put(page,"trials/B.md","Other edit\n");
  await dialog.getByText(/Undo last edit/).click();
  await expect(dialog.getByText(/The note changed after this edit/)).toBeVisible();
  expect(await read(page,"trials/A.md")).toContain("phase: open");
  expect(await read(page,"trials/B.md")).toBe("Other edit\n");
  await dialog.getByText("Close",{exact:true}).click();
  await page.locator(".base-pane").getByRole("button", { name: "New note", exact: true }).click();
  const form=page.locator(".new-row");
  await form.getByLabel("Title",{exact:true}).fill("TrialC");
  await form.getByLabel("score *").fill("invalid");
  await form.getByText("Create row").click();
  await expect(form.getByRole("alert")).toContainText("needs a number");
  await form.getByLabel("score *").fill("4");
  await form.getByText("Create row").click();
  await expect(form).toHaveCount(0);
  expect(await read(page,"trials/TrialC.md")).toContain("score: 4");
});

test("the installed paper helper rejects invalid paper identifiers before contacting a provider",async({page})=>{
  const pane=await citations(page);
  await pane.getByLabel("Lookup type").selectOption("revision");
  await pane.getByLabel("Paper identifier").fill("invalid-id");
  await pane.getByText("Look up",{exact:true}).click();
  await expect(pane.getByText(/Enter an arXiv identifier/)).toBeVisible();
});

test("portable layout preview strips executable panes and checks missing paths",async({page})=>{
  await page.goto("/");
  await more(page,"Portable workspaces");
  const pane=page.locator('[data-tool="workspaces"]');
  const waiting=page.waitForEvent("download");
  await pane.getByText("Export current layout").click();
  const file=await waiting;
  const bytes=await (await file.createReadStream()).toArray();
  const record=JSON.parse(Buffer.concat(bytes).toString());
  const layout=record.dock;
  let leaf=layout.grid.root;
  while (Array.isArray(leaf.data)) leaf=leaf.data[0];
  leaf.data.views.push("terminal","absent");
  leaf.data.tabGroups=[{id:"old",label:" Notes ",color:"invalid",collapsed:false,panelIds:["absent","terminal","absent"],componentParams:{command:"omit"}}];
  layout.panels.terminal={params:{kind:"terminal",command:"example"}};
  layout.panels.absent={params:{kind:"editor",path:"Old/Introduction.md"}};
  await put(page,"new-layout/Introduction.md","# Introduction\n");
  await pane.locator('input[type="file"]').setInputFiles({name:"layout.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(record))});
  await expect(pane.getByText(/1 omitted · 1 missing file/)).toBeVisible();
  await pane.getByLabel("Save as").fill("Portable test");
  await pane.getByLabel("Original folder").fill("Old");
  await pane.getByLabel("New folder").fill("new-layout");
  await pane.getByText("Preview layout").click();
  await pane.getByText("Import workspace",{exact:true}).click();
  await expect(pane.getByText("Workspace added")).toBeVisible();
  const stored=await read(page,".kandinsky/workspaces/Portable test.json");
  expect(stored).toContain("new-layout/Introduction.md");
  expect(stored).not.toContain("example");
  const saved=JSON.parse(stored).dock;
  const mapped=Object.keys(saved.panels).find(k=>saved.panels[k].params.path==="new-layout/Introduction.md");
  let branch=saved.grid.root;
  while (Array.isArray(branch.data)) branch=branch.data[0];
  expect(branch.data.tabGroups).toEqual([{id:expect.any(String),label:"Notes",color:"blue",collapsed:false,panelIds:[mapped]}]);
  await pane.getByText("Portable test",{exact:true}).click();
  await expect(page.getByText("Workspace “Portable test” could not be opened")).toHaveCount(0);
});
