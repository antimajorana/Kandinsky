// Device-only decisions for ordinary web links. The desktop's profile keeps only an exact host (including
// a non-default port) and a known choice. A path, search, login or vault setting never becomes a rule.
import { ownCore } from "./api";
import { drop, loadRaw, saveRaw } from "./prefs";

export const browserNames = {
  system: "System default",
  vivaldi: "Vivaldi",
  firefox: "Firefox",
  chrome: "Google Chrome",
  edge: "Microsoft Edge",
};
export type BrowserChoice = keyof typeof browserNames;
const known = (id: unknown): id is BrowserChoice => typeof id === "string" && Object.hasOwn(browserNames, id);
const prefix = "kandinsky.browser.v1.";

export function webHost(address: string): string {
  try {
    const url = new URL(address);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.host : "";
  } catch { return ""; }
}

export function browserFor(host: string): BrowserChoice | undefined {
  const value = host && loadRaw(prefix + host);
  return known(value) ? value : undefined;
}

export function rememberBrowser(host: string, browser?: BrowserChoice): boolean {
  if (!host) return false;
  if (browser) saveRaw(prefix + host, browser);
  else drop(prefix + host);
  return browserFor(host) === browser;
}

export function rememberedBrowsers(): { host: string; browser: BrowserChoice }[] {
  const rules: { host: string; browser: BrowserChoice }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const host = key.slice(prefix.length), browser = browserFor(host);
      if (browser) rules.push({ host, browser });
    }
  } catch { /* a restricted profile can still open links */ }
  return rules.sort((a, b) => a.host.localeCompare(b.host));
}

export async function installedBrowsers(): Promise<BrowserChoice[]> {
  const names = await ownCore<unknown[]>("GET", "/api/open-outside");
  return names.filter(known);
}

export async function launchBrowser(address: string, browser: BrowserChoice): Promise<void> {
  if (!webHost(address) || !known(browser)) throw Error("Choose a web address without sign-in credentials.");
  await ownCore("POST", "/api/open-outside", { url: address, browser: browser === "system" ? undefined : browser });
}
