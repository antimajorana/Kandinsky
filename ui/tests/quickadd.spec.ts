import { test, expect, type APIRequestContext } from "@playwright/test";
import { readFileSync } from "node:fs";

const headers = {"x-kandinsky":"1"};
const file = (name:string) => new URL(`../../plugins/obsidian/${name}`, import.meta.url);
const engine = (name:string) => import(file(name).href);
const destination = "qa/Inbox.md";
const original = "---\r\ntags: [paper]\r\n---\r\nBody\r\n";
const capture = {id:"inbox",name:"Record finding",type:"Capture",command:true,captureTo:destination,
  dateOrigin:{kind:"now"},task:true,format:{enabled:true,format:"{{VALUE}} #review"}};
const template = {id:"reading",name:"Reading note",type:"Template",templatePath:"templates/Reading.md",
  folder:{enabled:true,folders:["qa"]},fileNameFormat:{enabled:true,format:"Paper {{NAME}}"}};
const data = JSON.stringify({choices:[{type:"Multi",name:"Research",choices:[capture,template,{type:"Macro",name:"Custom script"}]}]});
const settings = ".obsidian/plugins/quickadd/data.json";
async function read(request:APIRequestContext,path:string) {
  return (await (await request.get("/api/file",{headers,params:{path}})).json()).text;
}
async function put(request:APIRequestContext,path:string,text:string) {
  expect((await request.put("/api/file",{headers,data:{path,text}})).ok()).toBeTruthy();
}

test("QuickAdd interprets dates, refuses scripts, and protects note destinations",async()=>{
  const {plan,flattenChoices,expand,insertion}=await engine("quickadd/engine.js");
  const rows=flattenChoices(JSON.parse(data).choices);
  expect(rows[0].title).toBe("Research / Record finding");
  expect(rows[2].issue).toContain("Macros");
  expect(expand("{{DATE:YYYY/MM/DD}} {{TIME:HH-mm-ss}} {{VALUE}}","A",new Date(2026,1,7,9,2,1))).toBe("2026/02/07 09-02-01 A");
  expect(()=>expand("{{MACRO:Run}}","",new Date())).toThrow();
  expect(()=>expand("<% tp.file.title %>","",new Date())).toThrow();
  expect(()=>insertion("---\nkey: broken\n","hi",false)).toThrow();
  const api={context:()=>({active:{path:destination}}),exists:async()=>true,readText:async()=>original,input:async()=>"X"};
  const top=await plan(api,capture);
  expect(original.slice(0,top.offset)+top.text+original.slice(top.offset)).toBe(original.replace("Body","- [ ] X #review\r\nBody"));
  expect((await plan(api,{...capture,prepend:true})).offset).toBe(original.length);
  expect((await plan(api,{...capture,captureToActiveFile:true,activeFileWritePosition:"bottom"})).offset).toBe(original.length);
  for(const path of ["../out",".kandinsky/config","a/.obsidian/test","D:\\a","/system","a.canvas","{{MACRO:x}}"]) {
    await expect(plan(api,{...capture,captureTo:path})).rejects.toThrow();
  }
  await expect(plan(api,{...capture,captureToActiveFile:true})).rejects.toThrow(/top or bottom/);
  await expect(plan(api,template)).rejects.toThrow(/already exists/);
});

test("Templater resolves common fields and leaves execution off until explicitly enabled",async()=>{
  const {expandTemplateText}=await engine("templater/engine.js");
  const ctx={targetPath:"journal/Results.md",now:new Date(2026,1,7),frontmatter:{project:"A"}};
  const source="<% tp.file.title %> <% tp.file.folder(true) %> <% tp.date.now('YYYY-MM-DD', 1) %> <% tp.frontmatter.project %>";
  expect((await expandTemplateText(source,ctx)).text).toBe("Results journal 2026-02-08 A");
  await expect(expandTemplateText("<%* tR += 'run' %>",ctx)).rejects.toThrow(/JavaScript/);
  await expect(expandTemplateText("<% tp.file.rename('new') %>",ctx)).rejects.toThrow(/JavaScript/);
  expect((await expandTemplateText("<%* tR += 'ok' %>",{...ctx,kandinsky:{plugin:{settings:{allow_scripts:true}}}})).text).toBe("ok");
});

test("the QuickAdd adapter previews a capture, rejects stale input and creates a template without changing Obsidian",async({page,request})=>{
  await put(request,settings,data);
  await put(request,".obsidian/plugins/quickadd/manifest.json",JSON.stringify({name:"QuickAdd",id:"quickadd",version:"2"}));
  await put(request,".obsidian/community-plugins.json",'["quickadd"]');
  await put(request,destination,original);
  await put(request,"templates/Reading.md","# {{VALUE}}\n");
  for (const name of ["engine.js","main.js","plugin.toml"]) {
    await put(request,".kandinsky/plugins/quickadd/"+name,readFileSync(file("quickadd/"+name),"utf8"));
  }
  await page.goto("/");
  await page.getByTestId("nav-research").waitFor();
  await page.locator("html[data-plugins-started]").waitFor({state:"attached"});
  const command=async(s:string)=>{
    await page.keyboard.press("F1");
    const palette=page.getByTestId("palette");
    await palette.getByRole("textbox").fill(s);
    await palette.locator(".item.sel").filter({hasText:s}).click();
  };
  async function enter(value:string) {
    await page.getByRole("dialog").getByRole("textbox").fill(value);
    await page.getByRole("button",{name:"Preview",exact:true}).click();
  }
  await command("QuickAdd: Research / Record finding");
  await enter("Trial");
  const save=page.getByRole("button",{name:"Save capture"});
  await expect(page.getByRole("dialog")).toContainText(destination);
  await put(request,destination,"Concurrent edit\n");
  await save.click();
  await expect(page.getByText(/note changed. Review it/).first()).toBeVisible();
  expect(await read(request,destination)).toBe("Concurrent edit\n");
  await command("QuickAdd: Research / Record finding");
  await enter("Measure again");
  await save.click();
  await expect.poll(()=>read(request,destination)).toBe("- [ ] Measure again #review\nConcurrent edit\n");
  await command("QuickAdd: choose a capture or template");
  await page.getByTestId("palette").getByText("Research / Reading note").click();
  const sample = `Sample ${test.info().repeatEachIndex}-${test.info().retry}`;
  await enter(sample);
  await page.getByRole("button",{name:"Create note",exact:true}).click();
  await expect.poll(()=>read(request,`qa/Paper ${sample}.md`)).toBe(`# ${sample}\n`);
  expect(await read(request,settings)).toBe(data);
  await page.getByRole("button",{name:"More tools"}).click();
  await page.getByRole("menuitem",{name:"Extensions"}).click();
  await page.getByRole("button",{name:/Your Obsidian Plugins/}).click();
  await expect(page.getByRole("switch",{name:"Adapter for QuickAdd"})).toHaveAttribute("aria-checked","true");
  await expect(page.getByText("Active · QuickAdd")).toBeVisible();
  await page.getByRole("button",{name:"Use QuickAdd"}).click();
  await expect(page.getByTestId("palette").getByText("Research / Reading note")).toBeVisible();
});
