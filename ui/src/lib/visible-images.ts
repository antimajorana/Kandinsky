import type { DockviewPanelApi } from "dockview-core";

// Vault pictures need a header-bearing fetch before an <img> can display them.
// Native loading="lazy" alone cannot defer that fetch. Share one observer and
// a small queue across all open views, including nested notes and Base cards.
type Job = () => Promise<void>;
const queued = new Set<Job>();
const watched = new WeakMap<Element, Job>();
const pending = new WeakMap<HTMLImageElement, Promise<void>>();
let observer: IntersectionObserver | undefined;
let running = 0;

function drain() {
  for (const job of queued) {
    if (running >= 4) return;
    queued.delete(job);
    running++;
    void job().finally(() => { running--; drain(); });
  }
}

function visibility(entries: IntersectionObserverEntry[]) {
  // On a jump, fetch the pictures on screen before the ones in the margin
  // above it. Decoding those can move the requested picture below the fold.
  const ahead: Job[] = [];
  for (const entry of entries) {
    const job = watched.get(entry.target);
    if (!job) continue;
    if (!entry.isIntersecting) { queued.delete(job); continue; }
    const box = entry.boundingClientRect;
    if (box.bottom >= 0 && box.top <= innerHeight && box.right >= 0 && box.left <= innerWidth) queued.add(job);
    else ahead.push(job);
  }
  for (const job of ahead) queued.add(job);
  drain();
}

/** Load once near the viewport. Unmounting cancels queued work and prevents
 * a late response from painting over a different image in a reused card. */
export function loadPicture(img: HTMLImageElement, load: (signal: AbortSignal) => Promise<string>, lazy = true, failed?: () => void): () => void {
  let cancelled = false;
  let controller: AbortController | undefined;
  let settle!: () => void;
  const done = new Promise<void>(resolve => { settle = resolve; });
  pending.set(img, done);
  const finish = () => {
    if (pending.get(img) === done) pending.delete(img);
    settle();
  };
  const stop = () => {
    if (watched.get(img) === job) { watched.delete(img); observer?.unobserve(img); }
    queued.delete(job);
  };
  const job = async () => {
    stop();
    controller = new AbortController();
    const { signal } = controller;
    // Release the slot even when sharing a download with a non-cancellable
    // consumer or waiting for a PDF engine that cannot interrupt its draw.
    const timer = setTimeout(() => controller?.abort(), 30_000);
    const aborted = new Promise<never>((_, reject) => {
      signal.onabort = () => reject(signal.reason);
    });
    try {
      const src = await Promise.race([load(signal), aborted]);
      if (!cancelled && !signal.aborted) img.src = src;
    } catch { if (!cancelled) failed?.(); }
    finally {
      clearTimeout(timer);
      signal.onabort = null;
      controller = undefined;
      finish();
    }
  };
  img.decoding = "async";
  if (lazy && typeof IntersectionObserver !== "undefined") {
    // scrollMargin extends the viewport inside nested pane scrollers on
    // supporting engines. Older WebViews still load pictures as they appear.
    observer ??= new IntersectionObserver(visibility, { rootMargin: "480px", scrollMargin: "480px" } as IntersectionObserverInit);
    watched.set(img, job);
    observer.observe(img);
  } else {
    queued.add(job);
    drain();
  }
  return () => { cancelled = true; controller?.abort(); stop(); finish(); };
}

let printGeneration = 0;
/** Print only while the original tab is still active. If images are slow,
 * tell the reader to retry instead of silently printing an incomplete copy. */
export async function printWithPictures(panel: DockviewPanelApi, notify: (message: string) => void) {
  const generation = ++printGeneration;
  const waits: Promise<void>[] = [];
  const promoted = new Map<HTMLImageElement, Job>();
  for (const img of document.images) {
    const done = pending.get(img);
    if (!done || !img.getClientRects().length) continue;
    const job = watched.get(img);
    if (job) {
      watched.delete(img);
      observer?.unobserve(img);
      promoted.set(img, job);
      queued.add(job);
    }
    waits.push(done.then(() => img.decode()).catch(() => {}));
  }
  if (waits.length) {
    drain();
    let cancel!: () => void;
    const left = new Promise<false>(resolve => { cancel = () => resolve(false); });
    const sub = panel.onDidActiveChange(e => {
      if (e.isActive) return;
      // Leaving a gallery mid-print should not keep fetching every cover
      // ahead of the newly opened tab. Restore the remaining lazy loads.
      for (const [img, job] of promoted) {
        if (!queued.delete(job)) continue;
        watched.set(img, job);
        observer?.observe(img);
      }
      cancel();
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const ready = await Promise.race([
        Promise.all(waits).then(() => true),
        left,
        new Promise<"timeout">(resolve => { timer = setTimeout(() => resolve("timeout"), 15_000); }),
      ]);
      if (!ready || generation !== printGeneration || !panel.isActive || !panel.isVisible) return;
      if (ready === "timeout") return notify("Pictures are still loading. Try printing again in a moment.");
    } finally {
      sub.dispose();
      clearTimeout(timer);
    }
  }
  if (panel.isActive && panel.isVisible) window.print();
}
