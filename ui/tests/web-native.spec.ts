import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const address = "https://example.org/study";
const redirected = "https://example.org/study/expanded";
const script = readFileSync(new URL("../../crates/kandinsky-app/src/article.js", import.meta.url), "utf8");

test("reader extracts only visible prose and the selected passage", async ({page}) => {
  await page.setContent('<nav>Never copied</nav><article><h1>Rainfall</h1><p>Summer rain.</p><form><p>Draft</p></form><aside><p>Sponsored</p></aside><p hidden>Hidden</p></article>');
  await page.locator("article > p").first().selectText();
  const result = await page.evaluate(script);
  expect(result).toMatchObject({title:"Rainfall", selected:"Summer rain.", blocks:[{text:"Summer rain.", heading:false}]});
});

async function start(page:Page, broken = false) {
  await page.addInitScript(({address, broken, redirected}) => {
    const commands:string[] = [];
    let child = "", location = address;
    const emit = (id: string, data: unknown) => window.dispatchEvent(new CustomEvent("kandinsky-native-page", {detail:{id,data}}));
    const changeLocation = (url: string) => {
      location = url;
      emit(child, {url, loading:false});
    };
    Object.assign(window, {
      commands, changeLocation, __kandinskyDesktop:true, __kandinskyNativeWeb:true,
      __TAURI_INTERNALS__: {
        invoke: async (name:string, {id, request}:{id:string; request:{op:string; request?:number}}) => {
          if (name !== "native_web") throw new Error("Unexpected bridge call");
          commands.push(request.op);
          if (request.op === "mount") {
            child = id;
            Object.assign(window, {child});
          }
          if (broken && request.op === "mount") throw new Error("Unavailable");
          if (request.op === "navigate") changeLocation(redirected);
          if (request.op === "article") emit(id, {source:location, request:request.request, article:{
            title:"Web tab fixture", blocks:[{heading:false,text:"One idea at a time."}], selected:"Quoted passage [[untrusted]]", truncated:false
          }});
          if (request.op === "status") return {url:location,back:false,forward:false};
          return null;
        }
      }
    });
  }, {address, broken, redirected});
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await page.evaluate(u => (window as unknown as {__kandinskyOpenWeb(u:string):void}).__kandinskyOpenWeb(u), address);
  await expect(page.getByLabel("Address", {exact:true})).toHaveValue(address);
}
const actions = (page:Page) => page.evaluate(() => (window as unknown as {commands:string[]}).commands);

test("the address follows redirects and keeps unsubmitted text while typing", async ({page}) => {
  await start(page);
  await expect.poll(()=>actions(page)).toContain("place");
  const field = page.getByLabel("Address", {exact:true});
  await field.fill("https://example.org/another-page");
  await field.press("Enter");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(redirected);

  await field.fill("draft.example.org");
  await page.evaluate(url => (window as unknown as {changeLocation(url:string):void}).changeLocation(url), address);
  await expect(field).toHaveValue("draft.example.org");
  await field.press("Tab");
  await expect(field).toHaveValue(address);
});

test("reader clips use only the reader's current selection", async ({page}) => {
  await start(page);
  await expect.poll(()=>actions(page)).toContain("place");
  await page.getByTitle("Reader mode", {exact:true}).click();
  const paragraph = page.locator(".web-pane article p");
  await expect(paragraph).toHaveText("One idea at a time.");

  const clip = page.getByTitle("Save web clip");
  const modal = page.getByRole("dialog", {name:"Save web clip"});
  await clip.click();
  await expect(modal.getByLabel("Include")).toHaveValue("article");
  await expect(modal.getByRole("option", {name:"Selected text"})).toHaveCount(0);
  await modal.getByRole("button", {name:"Cancel"}).click();

  await paragraph.selectText();
  await clip.click();
  await expect(modal.getByLabel("Include")).toHaveValue("selection");
  await expect(modal.locator("blockquote")).toHaveText("One idea at a time.");
});

test("native tabs have no site iframe, yield to modals, read and save a selection beside the page", async ({page}) => {
  await start(page);
  await expect.poll(()=>actions(page)).toContain("place");
  await expect(page.locator(".web-pane iframe")).toHaveCount(0);
  await page.getByTitle("Reader mode", {exact:true}).click();
  await expect(page.locator(".web-pane article")).toContainText("One idea at a time.");
  await expect.poll(()=>actions(page)).toContain("hide");
  await page.getByTitle("Exit reader mode").click();
  await expect.poll(async ()=>(await actions(page)).filter(op=>op==="place").length).toBeGreaterThan(1);
  await page.getByTitle("Save web clip").click();
  const modal = page.getByRole("dialog", {name:"Save web clip"});
  await expect(modal.locator("blockquote")).toHaveText("Quoted passage [[untrusted]]");
  await modal.getByLabel("Add #evergreen").check();
  const saving = page.waitForRequest(r => r.url().endsWith("/api/note/new") && r.method()==="POST");
  await modal.getByRole("button", {name:"Save note"}).click();
  const text = (await saving).postDataJSON().text as string;
  expect(text).toContain("#evergreen");
  expect(text).toContain(address);
  expect(text).toContain("Quoted passage");
  expect(text).not.toContain("[[untrusted]]");
  await expect(page.locator('.live-cm[data-note*="Web tab fixture"]')).toBeVisible();
  await expect(page.getByTitle("Save web clip")).toBeVisible();
});

test("a failed native mount leaves retry and external browser actions", async ({page}) => {
  await start(page,true);
  await expect(page.getByRole("button",{name:"Open outside"})).toBeVisible();
  await page.getByRole("button",{name:"Retry",exact:true}).click();
  await expect.poll(async ()=>(await actions(page)).filter(op=>op==="mount").length).toBe(2);
});

test("manual sleep from settings releases background web tabs", async ({page}) => {
  await start(page);
  await expect.poll(() => actions(page)).toContain("place");
  await page.keyboard.press("Meta+,");
  await page.getByRole("navigation", { name: "Settings pages" }).getByRole("button", { name: /^Files & Links/ }).click();
  await page.getByRole("button", { name: "Sleep inactive web tabs" }).click();
  await expect.poll(() => actions(page)).toContain("close");
  await page.evaluate(u => (window as unknown as {__kandinskyOpenWeb(u: string): void}).__kandinskyOpenWeb(u), address);
  await expect.poll(async () => (await actions(page)).filter(op => op === "mount").length).toBe(2);
});

test("sleep releases a background web tab, while a form in progress stays open", async ({page}) => {
  await start(page);
  await expect.poll(()=>actions(page)).toContain("place");
  const background = async () => {
    await page.evaluate(() => (window as unknown as {__kandinsky:{open(path:string):void}}).__kandinsky.open("notes/hubbard.md"));
    await expect(page.locator('.live-cm[data-note="notes/hubbard.md"]')).toBeVisible();
    await page.evaluate(() => (window as unknown as {__kandinsky:{hibernate(age:number):void}}).__kandinsky.hibernate(0));
  };
  await background();
  await expect.poll(()=>actions(page)).toContain("close");
  await page.evaluate(u => (window as unknown as {__kandinskyOpenWeb(u:string):void}).__kandinskyOpenWeb(u), address);
  await expect.poll(async ()=>(await actions(page)).filter(op=>op==="mount").length).toBe(2);
  await page.evaluate(() => {
    const id = (window as unknown as {child:string}).child;
    window.dispatchEvent(new CustomEvent("kandinsky-native-page",{detail:{id,data:{editing:true}}}));
  });
  await expect(page.locator(".web-pane")).toHaveAttribute("data-web-editing","true");
  await background();
  await expect.poll(async ()=>(await actions(page)).at(-1)).toBe("hide");
  expect((await actions(page)).filter(op=>op==="close")).toHaveLength(1);
});
