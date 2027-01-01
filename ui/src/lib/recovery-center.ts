import { mount, unmount } from "svelte";
import { api } from "./api";
import { resolveInVault } from "./paths";
import { recoveryPath } from "./recovery";

export async function showRecovery() {
  const {default: RecoveryCenter} = await import("../components/RecoveryCenter.svelte");
  const dialog = mount(RecoveryCenter, {target: document.body, props: {onclose: () => { void unmount(dialog); }}});
}

const root = recoveryPath("");
export async function drafts() {
  const entries: {path:string; time:number}[] = [];
  if (!await api.exists(root.slice(0,-1))) return entries;
  const folders = [root.slice(0,-1)];
  const visited = new Set<string>();
  while (folders.length) {
    const folder = folders.pop()!;
    if (visited.has(folder)) continue;
    if (visited.size >= 500) throw Error("Too many recovery folders. Review .kandinsky/cache/recovery directly.");
    visited.add(folder);
    for (const entry of await api.tree(folder, true)) {
      if (!entry.path.startsWith(folder + "/")) continue;
      const path = entry.path.slice(root.length);
      if (!path || resolveInVault(path) !== path || /[\\:\0]/.test(path)) continue;
      if (entry.kind === "dir") folders.push(entry.path);
      // The editor clears a draft by writing an empty file.
      else if (entry.kind === "file" && entry.size !== 0) entries.push({path, time:(entry.modified ?? 0)*1000});
    }
  }
  return entries.sort((a,b) => b.time - a.time);
}

export async function saveDraftCopy(path:string, text:string) {
  // Always make a plain text copy. A draft can be a script or app configuration.
  const name = path.split("/").pop()!;
  const stem = name.replace(/\.(md|txt)$/i, "").replace(/^\.+/, "").slice(0,120) || "Draft";
  const extension = /\.md$/i.test(name) ? ".md" : ".txt";
  for (let i=1; i<=100; i++) {
    const dest = "Recovered/" + stem + (i > 1 ? " (" + i + ")" : "") + extension;
    if ((await api.createFile(dest, text)).written) return dest;
  }
  throw Error("Choose Copy text to save this draft under a different name.");
}
