// Check public release metadata only. Never run or trust a URL from a feed.
import { ownCore } from "./api";
import { load, save } from "./prefs";
import { toast } from "./state.svelte";
import { openOutside } from "./web-links";
import { automatic, weeklyEnabled, downloadsEnabled, stage, download, forgetOlderDownload } from "./windows-download.svelte";

const repository = "antimajorana/Kandinsky";
const endpoint = "https://api.github.com/repos/" + repository + "/releases/latest";
const period = 7 * 86400000;
const last = "kandinsky.updates.checked";
const notified = "kandinsky.updates.notified";
export const releaseUrl = (tag: string) => "https://github.com/" + repository + "/releases/tag/" + tag;

type Release = { tag_name?: string; draft?: boolean; prerelease?: boolean; assets?: {name:string; size:number}[] };
const version = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(beta|rc)\.[1-9]\d*)?$/;

export function newerStableTag(current: string, tag?: string): string | null {
  const from = version.exec(current);
  const to = typeof tag === "string" && tag.startsWith("v") ? version.exec(tag.slice(1)) : null;
  if (!tag || !from || !to || to[4]) throw Error("Unexpected release");
  for (let i=1; i<=3; i++) {
    if (+to[i] < +from[i]) return null;
    if (+to[i] > +from[i]) break;
    if (i===3 && !from[4]) return null;
  }
  return tag;
}

export function newerWindowsBuild(current: string, data: Release): string | null {
  if (data.draft !== false || data.prerelease !== false) throw Error("Unexpected release");
  const tag = newerStableTag(current, data.tag_name);
  if (!tag) return null;
  if (!Array.isArray(data.assets) || !data.assets.some(a => a.name === "Kandinsky_" + tag.slice(1) + "_x64-setup.exe" && a.size > 0)) throw Error("Missing installer");
  return tag;
}

let active: Promise<string | null> | undefined;
const installed = async () => (await ownCore<{version:string}>("GET", "/api/version")).version;

export async function checkUpdate() {
  return lookup(await installed());
}

function lookup(current: string) {
  return active ??= (async () => {
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 12000);
    try {
      const result = await fetch(endpoint, { credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", signal: abort.signal });
      if (!result.ok) throw Error("Cannot reach releases");
      const newer = newerWindowsBuild(current, await result.json());
      forgetOlderDownload(newer);
      save(last, Date.now());
      return newer;
    } finally { clearTimeout(timeout); }
  })().finally(() => { active = undefined; });
}

function due() {
  const elapsed = Date.now() - load<number>(last, 0);
  return weeklyEnabled() && navigator.onLine && !(elapsed >= 0 && elapsed < period);
}

export async function weeklyUpdate() {
  if (!due()) return;
  try {
    const current = await installed();
    const run = async () => {
      // Another window may have checked or withdrawn consent while we waited.
      if (!due()) return;
      // Record attempts as well as successes. If storage is blocked, stay offline.
      localStorage.setItem(last, JSON.stringify(Date.now()));
      const tag = await lookup(current);
      if (!tag || !weeklyEnabled()) return;
      if (downloadsEnabled() && download.ready?.tag !== tag) {
        await stage(tag, true);
        return;
      }
      if (tag === load(notified, "") || download.ready?.tag === tag) return;
      save(notified, tag);
      toast("Kandinsky " + tag + " is available", "Review the Windows release on GitHub.", "info", 18000,
        { label: "View release", run: () => void openOutside(releaseUrl(tag)) });
    };
    if (navigator.locks) await navigator.locks.request(automatic, run);
    else await run();
  } catch { /* Offline sessions stay quiet. A manual check always reports errors. */ }
}
