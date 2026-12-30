// The site is in a separate native child, never in the app's document. All requests are
// scoped to one mount, even when two windows are visiting the same URL.
import { webAddress } from "./web-reading";
type Payload = Record<string, unknown>;
type Invoke = (name: string, args: {id: string; request: Payload}) => Promise<Payload | null>;

export function nativeRequest(id: string, request: Payload): Promise<Payload | null> {
  const bridge = (window as unknown as {__TAURI_INTERNALS__?: {invoke: Invoke}}).__TAURI_INTERNALS__;
  return bridge?.invoke("native_web", {id, request}) ?? Promise.reject(Error("The Windows browser is unavailable."));
}

// A native child sits above the app's HTML. Keep it out of the way while the shell owns that space.
const overlays = '[aria-modal="true"],dialog[open],[role="menu"],.dv-drop-target-dropzone,.kandinsky-resizing,.palette-backdrop,.context-menu';
function placement(host: HTMLElement) {
  if (!host.isConnected || document.hidden || !host.getClientRects().length || document.querySelector(overlays)) return null;
  const r = host.getBoundingClientRect();
  const x = Math.max(0, r.left), y = Math.max(0, r.top);
  const w = Math.min(innerWidth, r.right) - x, h = Math.min(innerHeight, r.bottom) - y;
  if (w < 8 || h < 8 || document.elementFromPoint(x + w / 2, y + h / 2) !== host) return null;
  const px = (n: number) => Math.round(n * devicePixelRatio);
  return {x:px(x), y:px(y), width:px(w), height:px(h)};
}

export function nativeTab(host: HTMLElement, initial: string, receive: (event: Payload) => void, failed: (message: string) => void) {
  const id = crypto.randomUUID();
  let disposed = false, mounted = false, paused = false, stopped = false;
  let frame = 0, last = "";
  // Serialize mount, visibility and close. A panel closed during creation must still release its child.
  let pending = Promise.resolve();
  function send(request: Payload) {
    pending = pending.then(async () => {
      if ((disposed || stopped) && request.op !== "close") return;
      const result = await nativeRequest(id, request);
      if (request.op === "mount") mounted = true;
      if (!disposed && result?.url && typeof result.url === "string" && webAddress(result.url)) {
        receive({url: result.url, back:result.back, forward:result.forward});
      }
    }).catch(() => {
      if (disposed || stopped) return;
      if (request.op !== "mount" && request.op !== "place" && request.op !== "hide") {
        if (request.op !== "status") receive({error:true});
        return;
      }
      stopped = true;
      void nativeRequest(id, {op:"close"}).catch(() => {});
      failed("This page couldn't open in a native tab. Retry or open it in your browser.");
    });
  }
  function sync() {
    frame = 0;
    if (disposed || stopped) return;
    const rect = paused ? null : placement(host);
    const key = JSON.stringify(rect);
    if (last === key) return;
    if (!last && !rect) return;
    if (!last) send({op:"mount", url:initial, bounds:rect});
    last = key;
    send(rect ? {op:"place", bounds:rect} : {op:"hide"});
  }
  function schedule() {
    if (!frame && !disposed && !stopped) frame = requestAnimationFrame(sync);
  }
  function event(e: Event) {
    const detail = (e as CustomEvent).detail;
    if (disposed || detail?.id !== id) return;
    const data = detail.data;
    receive(data);
  }
  const resize = new ResizeObserver(schedule);
  resize.observe(host);
  const changes = new MutationObserver(schedule);
  changes.observe(document.body, {subtree:true, childList:true, attributes:true, attributeFilter:["aria-modal","open","class"]});
  window.addEventListener("kandinsky-native-page", event);
  window.addEventListener("resize", schedule);
  document.addEventListener("scroll", schedule, true);
  document.addEventListener("visibilitychange", sync);
  // A pushState transition need not cause a load event. Ask the browser for the real address.
  const poll = setInterval(() => {
    if (mounted && !disposed && !stopped && last !== "null") send({op:"status"});
  }, 1500);
  schedule();
  return {
    send,
    pause(value:boolean) { paused = value; sync(); },
    close() {
      disposed = true;
      cancelAnimationFrame(frame);
      clearInterval(poll);
      resize.disconnect();
      changes.disconnect();
      window.removeEventListener("kandinsky-native-page", event);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("scroll", schedule, true);
      document.removeEventListener("visibilitychange", sync);
      send({op:"close"});
    },
  };
}
