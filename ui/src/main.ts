import "@fontsource/inter/400.css";
import "@fontsource/inter/400-italic.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/400-italic.css";
import "@fontsource/jetbrains-mono/600.css";
// serif fonts for notes (editor.prose_font), carried so they look the same on every device; fetched only when used
import "@fontsource/literata/400.css";
import "@fontsource/literata/400-italic.css";
import "@fontsource/literata/600.css";
import "@fontsource/literata/700.css";
import "@fontsource/source-serif-4/400.css";
import "@fontsource/source-serif-4/400-italic.css";
import "@fontsource/source-serif-4/600.css";
import "@fontsource/source-serif-4/700.css";
import "katex/dist/katex.min.css";
import "@xterm/xterm/css/xterm.css";
import "./vendor/dockview/dockview.css";
import "./styles/tokens.css";
import "./styles/palettes.css";
import "./styles/contrast.css";
import "./styles/base.css";
import "./styles/dockview-theme.css";
import "./styles/chrome.css";
import "./styles/markdown.css";
import "./styles/editor.css";
import "./styles/syntax.css";
import "./styles/touch.css";
import "./styles/shape-paper.css";
import "./styles/workspace-themes.css";
import { attachPenBridge } from "./lib/pen-bridge";
import { guardResizing } from "./lib/resize-guard";
import "./lib/editor-insert-bus";
// first, before any pointer listener: a Wacom pen in the Linux app arrives as a mouse (pen-bridge.ts)
attachPenBridge();
guardResizing(); // a divider drag whose end was lost never leaves terminals without the pointer (resize-guard.ts)
import { mount } from "svelte";
import App from "./App.svelte";
import CaptureWindow from "./CaptureWindow.svelte";
import { reloadInterface, watchUiBuild } from "./lib/ui-reload";

// `/#capture` is the quick-capture window: one box, none of the app is mounted. Both are imported
// up front on purpose: mounting the app after an awaited import made its first keys arrive before
// its listeners (a key pressed right after the page loads was lost).
const app = mount(location.hash === "#capture" ? CaptureWindow : App, { target: document.getElementById("app")! });
if (location.hash !== "#capture") void watchUiBuild();
export default app;

// A page from before an update asks for a chunk the new build has not ("error loading dynamically imported module …
// Base-oAVxpisc.js"): the new page instead, once a minute at most (never a reload loop)
window.addEventListener("vite:preloadError", (e) => {
  try {
    const last = Number(sessionStorage.getItem("kandinsky.chunkReload") ?? 0);
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem("kandinsky.chunkReload", String(Date.now()));
  } catch { /* no storage: reload all the same */ }
  e.preventDefault();
  if (location.hash === "#capture") location.reload();
  else void reloadInterface();
});

// a link to a web page anywhere in the app (a note, a property, a plugin's page): a tab when the site allows it
// (lib/web-links.ts); Shift+click, or a link marked `data-outside` (a meeting's Join): the system's browser; Ctrl / Alt /
// middle click keep their meaning
document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey) return;
  const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || !/^https?:/i.test(a.href) || a.origin === location.origin || a.hasAttribute("download")) return;
  e.preventDefault();
  const outside = e.shiftKey || a.hasAttribute("data-outside");
  void import("./lib/web-links").then((m) => (outside ? m.openOutside(a.href) : m.openWeb(a.href)));
}, true);

// the desktop app's hand-off: a page a plugin, a mail or a PDF opened with window.open (or a link that would have
// replaced the app) comes back here as a Web tab when `[web] open_links = "tab"` (crates/kandinsky-app main.rs `web_link`)
(window as unknown as { __kandinskyOpenWeb?: (url: string) => void }).__kandinskyOpenWeb = (url) =>
  void import("./lib/web-links").then((m) => m.routeWebTab(url));
