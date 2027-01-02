// Exercise the actual desktop bridge and a top-level WebView2 child in a disposable Windows profile.
// The local fixture refuses framing. Neither a live site nor a user account is involved.
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";

if (process.platform !== "win32" || !process.env.CI) throw Error("Run in Windows CI with a disposable user profile");

async function smoke() {
  const report = result => fetch("/result", {method:"POST", body: String(result)});
  try {
    if (!window.__kandinskyNativeWeb) throw Error("Native bridge missing");
    // This fixture uses KANDINSKY_UI_URL. Only the app's locked local
    // editor is allowed to request setup. An old tag keeps this offline.
    const refusal = await window.__TAURI_INTERNALS__.invoke("install_update",
      {tag:"v0.0.0", sha:"0".repeat(64)}).then(() => "", e => String(e));
    if (!/not allowed|denied|forbidden/i.test(refusal)) throw Error("Expected an update permission refusal, received " + refusal);
    const id = "smoke";
    const call = request => window.__TAURI_INTERNALS__.invoke("native_web", {id, request});
    const bounds = {x: 25, y: 80, width: 410, height: 245};
    const url = location.origin + "/article";
    let pass;
    const article = new Promise(resolve => { pass = resolve; });
    window.addEventListener("kandinsky-native-page", e => {
      if (e.detail.id === id && e.detail.data.article) pass(e.detail.data.article);
    });
    localStorage.setItem("editor","private");
    await call({op:"mount", url, bounds});
    await call({op:"place", bounds});
    let result;
    for (let i=0; i<40 && !result; ++i) {
      await call({op:"article",request:i});
      result = await Promise.race([article, new Promise(r=>setTimeout(r,250))]);
    }
    if (result?.blocks?.[0]?.text !== "Separate profile") throw Error("Child isolation or extraction failed. " + JSON.stringify(result));
    if ((await call({op:"status"})).url !== url) throw Error("Wrong child location");
    await call({op:"hide"});
    await call({op:"place", bounds:{...bounds,width:295}});
    await call({op:"close"});
    await call({op:"forget"});
    if (localStorage.getItem("editor") !== "private") throw Error("Editor data affected");
    await report("ok");
  } catch (e) { await report(e); }
}

const root = mkdtempSync(join(tmpdir(), "kandinsky-tab-"));
const vault = join(root, "vault");
mkdirSync(vault);
const server = createServer();
let child, timer;
try {
  const outcome = new Promise((ok,fail) => {
    timer = setTimeout(()=>fail(Error("Native browser smoke test timed out")), 90_000);
    server.on("request", (req,res)=>{
      if (req.url === "/result" && req.method==="POST") {
        let message = "";
        req.on("data", data=>message+=data);
        req.on("end",()=>{res.end(); if (message === "ok") ok(); else fail(Error(message));});
        return;
      }
      res.setHeader("Content-Type","text/html");
      res.setHeader("X-Frame-Options","DENY");
      res.setHeader("Content-Security-Policy","frame-ancestors 'none'");
      res.end(req.url === "/article" ?
        '<article><h1>Local page</h1><p></p></article><script>document.querySelector("p").textContent=window.top===window&&!localStorage.editor&&!window.__TAURI_INTERNALS__?"Separate profile":"Unexpected environment"</script>' :
        '<script>('+smoke.toString()+')()</script>');
    });
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const env = {...process.env, KANDINSKY_UI_URL: "http://127.0.0.1:" + server.address().port + "/",
    XDG_STATE_HOME: root, XDG_CONFIG_HOME: root, XDG_DATA_HOME: root, XDG_CACHE_HOME: root,
    KANDINSKY_VAULTS:join(root,"vaults.toml"), KANDINSKY_NO_BROWSER:"1", KANDINSKY_NO_NOTIFY:"1"};
  child = spawn(resolve("target/debug/kandinsky-app.exe"), [vault], {env, stdio:"inherit"});
  await Promise.race([outcome, once(child,"exit").then(([code])=>{throw Error("Kandinsky exited early "+code);})]);
  console.log("WebView2 loaded a standalone site, read it, resized, hid, closed and cleared only its browsing profile.");
} finally {
  clearTimeout(timer);
  server.close();
  if (child?.pid && child.exitCode === null) {
    const exit = once(child,"exit");
    child.kill();
    await exit;
  }
  rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:300});
}
