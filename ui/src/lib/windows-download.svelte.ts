// Windows owns the network requests, cache path and Explorer command.
// The preference is one value so turning checks off also revokes downloads.
import { drop, load, save } from "./prefs";
import { toast } from "./state.svelte";

export const automatic = "kandinsky.updates.weekly";
const receipt = "kandinsky.updates.staged";
export const downloadsEnabled = () => load<unknown>(automatic, false) === "download";
export const weeklyEnabled = () => load<unknown>(automatic, false) === true || downloadsEnabled();
const native = (globalThis as {__TAURI_INTERNALS__?: {
  invoke(method: string, data?: Record<string, string>): Promise<unknown>;
}}).__TAURI_INTERNALS__;

type Receipt = {tag: string; sha: string};
const sha256 = /^[a-f0-9]{64}$/;
function remembered(): Receipt | null {
  const r = load<Receipt | null>(receipt, null);
  return r && typeof r.tag === "string" && /^v\d+\.\d+\.\d+$/.test(r.tag) &&
    typeof r.sha === "string" && sha256.test(r.sha) ? r : null;
}

export const download = $state({ ready: remembered(), busy: "", error: "", background: false });
let cancelled = false;

export function forgetOlderDownload(current: string | null) {
  if (!download.ready || download.ready.tag === current) return;
  drop(receipt);
  download.ready = null;
}

export function stopDownload() {
  if (!download.busy) return;
  cancelled = true;
  void native?.invoke("cancel_update").catch(() => {});
}

export function changePreference(enabled: boolean, transfer: boolean) {
  if (enabled) localStorage.setItem(automatic, JSON.stringify(transfer ? "download" : true));
  else localStorage.removeItem(automatic);
  if (download.background && !downloadsEnabled()) stopDownload();
}

if (native) window.addEventListener("storage", e => {
  if (!e.key || e.key === receipt) download.ready = remembered();
  if (download.background && !downloadsEnabled()) stopDownload();
});

export async function reveal() {
  if (!download.ready || !native) return;
  const {tag, sha} = download.ready;
  try {
    await native.invoke("show_update", {tag, sha});
  } catch {
    drop(receipt);
    download.ready = null;
    download.error = "The saved installer is missing or changed. Download it again.";
  }
}

export async function stage(tag: string, background = false) {
  if (download.busy || !native || (background && !downloadsEnabled())) return;
  download.busy = tag;
  download.background = background;
  download.error = "";
  cancelled = false;
  try {
    const sha = await native.invoke("download_update", {tag});
    if (cancelled || (background && !downloadsEnabled())) return;
    if (typeof sha !== "string" || !sha256.test(sha)) throw Error();
    download.ready = {tag, sha};
    save(receipt, {tag, sha});
    if (background) toast("Kandinsky " + tag + " downloaded", "Checksum verified. Save your work and close Kandinsky before running setup.", "info", 18000,
      {label: "Show in folder", run: () => void reveal()});
  } catch {
    if (!cancelled) {
      download.error = "Couldn’t download and verify the installer. Try again or visit GitHub.";
      if (background) toast("Kandinsky " + tag + " is available", "Check the download in Settings → About & feedback.", "info");
    }
  } finally {
    download.busy = "";
    download.background = false;
  }
}
