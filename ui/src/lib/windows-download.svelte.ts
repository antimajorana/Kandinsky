// Windows owns the network requests, cache path and setup confirmation.
// The preference is one value so turning checks off also revokes downloads.
import { drop, load, save } from "./prefs";
import { toast } from "./state.svelte";
import { openSettingsAt } from "./settings-nav.svelte";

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

export const download = $state({
  ready: remembered(), available: "", busy: "", error: "", background: false,
  action: "" as "" | "reveal" | "install" | "started",
});
let cancelled = false;

export const reviewUpdate = { label: "Review update", run: () => openSettingsAt("about") };

export function rememberLatest(current: string | null) {
  download.available = current ?? "";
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

// Never clear a newer receipt written by another window during verification.
function invalidReceipt(tag: string, sha: string) {
  if (download.ready?.tag !== tag || download.ready.sha !== sha) return;
  drop(receipt);
  download.ready = null;
  download.error = "The saved installer is missing or changed. Check for updates and download it again.";
}

export async function reveal() {
  if (!download.ready || !native || download.action || download.busy) return;
  download.action = "reveal";
  download.error = "";
  const {tag, sha} = download.ready;
  try {
    await native.invoke("show_update", {tag, sha});
  } catch {
    invalidReceipt(tag, sha);
  } finally { download.action = ""; }
}

/** Only the explicit Install button reaches this path. The native command
 * checks the release again and obtains consent before handing off to Windows. */
export async function install(tag: string) {
  if (!native || !tag || download.ready?.tag !== tag || download.action || download.busy) return;
  const {sha} = download.ready;
  download.action = "install";
  download.error = "";
  let release: ((started: boolean) => void) | undefined;
  try {
    const { prepareUpdate } = await import("./prepare-update");
    release = await prepareUpdate();
    if (download.ready?.tag !== tag || download.ready.sha !== sha) {
      download.error = "The download changed. Check for updates again.";
      return;
    }
    const started = await native.invoke("install_update", {tag, sha});
    if (started === true) download.action = "started";
    else if (started !== false) throw Error();
  } catch (e) {
    if (e === "Check the download again") invalidReceipt(tag, sha);
    else download.error = (typeof e === "string" ? e : e instanceof Error ? e.message : "") ||
      "Couldn’t start setup. Try again or choose Show in folder to install manually.";
  } finally {
    if (download.action !== "started") download.action = "";
    release?.(download.action === "started");
  }
}

export async function stage(tag: string, background = false) {
  if (download.busy || download.action || !native || (background && !downloadsEnabled())) return;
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
    if (background) toast("Kandinsky " + tag + " is ready to install", undefined, "info", 18000, reviewUpdate);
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
