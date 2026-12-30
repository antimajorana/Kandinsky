// Ordinary links respect explicit device choices first, then the workspace's tab, window or browser setting.
// Native web tabs navigate as a top-level page. A fallback frame without desktop integration first checks the site.
import { browserFor, browserNames, launchBrowser, webHost } from "./external-browser";
import { api, ownCore } from "./api";
import { open } from "./dock";
import { settings } from "./settings.svelte";
import { confirmDialog } from "./confirm";
import { toast } from "./state.svelte";
import { errText } from "./text";

const sites = new Map<string, Promise<boolean>>();
export const nativeWeb = !!(globalThis as unknown as { __kandinskyNativeWeb?: boolean }).__kandinskyNativeWeb;
/** A desktop with the integrated frame script (for platforms using framed web tabs). */
export const framesAnything = !!(globalThis as unknown as { __kandinskyFramesAnything?: boolean }).__kandinskyFramesAnything;
/** This run's token, known only to Kandinsky's top page and the web tabs' page script (kandinsky-app frame_page.js): a web tab's
 *  message counts only with it, so a framed site cannot speak as the script (Web.svelte). */
export const frameToken = (globalThis as unknown as { __kandinskyFrameToken?: string }).__kandinskyFrameToken ?? "";
/** The desktop app's window (kandinsky-app main.rs says so before the page runs), not a plain browser. */
export const desktopApp = !!(globalThis as unknown as { __kandinskyDesktop?: boolean }).__kandinskyDesktop;

/** The system's browser, whatever `[web] open_links` says (Shift+click, "Open in the browser"): through the desktop's
 *  core, since the desktop window turns every window.open into a tab of Kandinsky; in a plain browser (or a server that
 *  refuses) window.open, which is a tab of that browser. */
export async function openOutside(url: string): Promise<void> {
  try { await ownCore("POST", "/api/open-outside", { url }); } catch { window.open(url, "_blank", "noopener"); }
}

/** "Web tabs: forget sign-ins and site data": every website's cookies, storage and cache, Kandinsky's own kept (kandinsky-app
 *  browser.rs) — asked first, since it signs you out of every site. Web tabs are frames of Kandinsky's page and so share
 *  its network session: this is how their data is kept apart from Kandinsky's. */
export async function forgetWebData(): Promise<void> {
  const hint = "Every website's cookies, stored data and cache in Kandinsky's web tabs and browsing windows go, so you are signed out of every site. Kandinsky's own data and your vault stay as they are.";
  if (!(await confirmDialog("Forget sign-ins and site data?", hint, "Forget"))) return;
  try {
    const r = await ownCore<{ sites: number }>("POST", "/api/shell/forget-web-data");
    toast("Site data forgotten", r.sites ? `${r.sites} site${r.sites === 1 ? "" : "s"} forgotten; you are signed out of them.` : "No site kept any data.", "success");
  } catch (e) { toast("Site data not forgotten", errText(e), "error"); }
}

export function openWeb(url: string): void {
  // a DOI is a paper: its note, or the offer to file it (doi-links.ts); the page itself when that cannot be done
  if (/doi\.org\/10\.|^doi:/i.test(url)) {
    void import("./doi-links").then(async (m) => { const doi = m.doiOf(url); if (!doi || !(await m.openDoi(doi))) openPage(url); });
    return;
  }
  // a file on a server Kandinsky browses (a copyparty link): that file in Kandinsky, as the explorer opens it
  if (owned?.(url)) return;
  openPage(url);
}

// who claims an address before it opens as a page: the file sources (file-sources.svelte.ts), set when they load. A
// synchronous check, so a page that opens anyway still opens within the click (a browser blocks a late window.open).
let owned: ((url: string) => boolean) | null = null;
export const claimLinks = (fn: (url: string) => boolean): void => { owned = fn; };

/** A remembered choice applies to a new link. On failure keep it in reach and let the user pick another
 *  browser, without retrying the same rule or silently handing the URL to another application. */
export function tryRememberedBrowser(url: string): boolean {
  if (!desktopApp) return false;
  const host = webHost(url);
  const browser = browserFor(host);
  if (!browser) return false;
  void launchBrowser(url, browser).catch(() => {
    toast(`Could not open ${host} in ${browserNames[browser]}`, "Review browser choices in Files & Links.", "error",
      8000, { label: "Open here", run: () => open({ kind: "web", url }) });
  });
  return true;
}

/** A window.open returned by the desktop app. The shell has already selected tab mode. */
export function routeWebTab(url: string): void {
  if (!tryRememberedBrowser(url)) open({ kind: "web", url });
}

/** A web page in Kandinsky (a tab or its browsing window, `[web] open_links`). */
export function openPage(url: string): void {
  let host = "";
  try { host = new URL(url).host; } catch { return void window.open(url, "_blank", "noopener"); }
  if (!/^https?:/i.test(url)) return void window.open(url, "_blank", "noopener"); // mailto: and the like: their handler
  // Kandinsky in a plain browser (a vault on a server): a tab of that browser, as any web page's links
  if (!desktopApp) return void window.open(url, "_blank", "noopener");
  if (tryRememberedBrowser(url)) return;
  if ((settings.config?.web?.open_links ?? "tab") !== "tab") return void window.open(url, "_blank", "noopener");
  if (nativeWeb || framesAnything) return void open({ kind: "web", url });
  // a failed ask (the core restarting) opens a window this time and is asked again next time, not kept as the answer
  if (!sites.has(host)) sites.set(host, api.webFrameable(url).catch(() => (sites.delete(host), false)));
  void sites.get(host)!.then((ok) => (ok ? open({ kind: "web", url }) : void window.open(url, "_blank", "noopener")));
}
