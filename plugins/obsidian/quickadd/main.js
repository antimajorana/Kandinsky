import { flattenChoices, plan } from "./engine.js";

const settings = ".obsidian/plugins/quickadd/data.json";
async function choices(api) {
  if (!await api.exists(settings)) throw Error("Open a vault with saved QuickAdd choices in " + settings);
  return flattenChoices(JSON.parse(await api.readText(settings)).choices);
}

export async function applyChoice(api, choice) {
  const preview = await plan(api,choice);
  if (!preview) return;
  const {path,text,create,action} = preview;
  const hint = text.length > 450 ? text.slice(0,450) + "…" : text;
  if (!await api.confirm(action + " " + path + "?", {hint, ok: create ? "Create note" : "Save capture"})) return;
  if (create) {
    if (!await api.createFile(path,text)) throw Error("Another note now exists here. Nothing was replaced.");
  } else {
    await api.insertIntoNote(path,preview.expected,preview.offset,text);
  }
  if (choice.openFile) api.open(path);
  api.toast("QuickAdd", "Saved to " + path, "success", {label:"Open", run:() => api.open(path)});
}

export async function register(api) {
  const run = async fn => {
    try { await fn(); }
    catch (e) { api.toast("QuickAdd",e.message || String(e),"error"); }
  };
  api.registerCommand({id:"choices",title:"QuickAdd: choose a capture or template",run:() => run(async () => {
    const rows = await choices(api);
    if (!rows.length) throw Error("No saved QuickAdd choices in this vault.");
    api.pick({
      tag:"QuickAdd",placeholder:"Choose a capture or template…",
      items:rows.map(({title,choice,issue},i) => ({
        title,value:String(i),detail:issue || choice.templatePath || (choice.captureToActiveFile ? "Active note" : choice.captureTo),
        section:issue ? "Needs review" : choice.type,
      })),
      onpick:id => run(() => applyChoice(api,rows[Number(id)].choice)),
    });
  })});
  // Direct commands follow QuickAdd's lightning-bolt switch. Re-read before every run.
  const rows = await choices(api).catch(() => []);
  const ids = new Set();
  for (const {title,choice,issue} of rows) {
    if (issue || !choice.command || !/^[a-zA-Z0-9_-]{1,100}$/.test(choice.id || "") || ids.has(choice.id)) continue;
    ids.add(choice.id);
    api.registerCommand({id:"choice-"+choice.id,title:"QuickAdd: "+title,run:() => run(async () => {
      const current = (await choices(api)).filter(r => r.choice?.id === choice.id && r.choice?.command);
      if (current.length !== 1) throw Error("This choice changed. Reopen the QuickAdd chooser.");
      await applyChoice(api,current[0].choice);
    })});
  }
}
