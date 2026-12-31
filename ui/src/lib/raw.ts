// Local files as blob: URLs. /api/raw requires the x-kandinsky header, which <img src> cannot send,
// so images are fetched once with the header and cached as object URLs.
import { api } from "./api";
import { keepCapped } from "./capped";
import { loadPicture } from "./visible-images";

type Picture = { promise: Promise<string>; bytes: number; url?: string; controller?: AbortController; readers: number };
const cache = new Map<string, Picture>();
// Hundreds of tiny thumbnails fit comfortably. A handful of original photos
// can be larger than the entire gallery. Retain at least the last one in use.
const KEPT = 400;
const MAX_BYTES = 96 * 1024 * 1024;
let heldBytes = 0;

/** The cached URL of `key` (made the newest), else `make`'s, remembered; a failure is not remembered. */
function cached(key: string, make: (signal?: AbortSignal) => Promise<Blob>, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const hit = cache.get(key);
  if (hit) {
    keepCapped(cache, key, hit, KEPT, forget);
    return read(key, hit, signal);
  }
  const controller = signal ? new AbortController() : undefined;
  const promise = make(controller?.signal).then((blob) => {
    if (controller?.signal.aborted) throw controller.signal.reason;
    const url = URL.createObjectURL(blob);
    if (cache.get(key) === entry) {
      entry.controller = undefined;
      entry.url = url;
      entry.bytes = blob.size;
      heldBytes += blob.size;
      for (const [k, item] of cache) {
        if (heldBytes <= MAX_BYTES || heldBytes === item.bytes) break;
        if (!item.url) continue; // a pending request holds no blob
        cache.delete(k);
        forget(item);
      }
    }
    return url;
  });
  const entry: Picture = { promise, bytes: 0, controller, readers: 0 };
  promise.catch(() => { if (cache.get(key) === entry) cache.delete(key); });
  keepCapped(cache, key, entry, KEPT, forget);
  return read(key, entry, signal);
}

// Several cards can share a cover. Only the last cancelled reader may abort
// the fetch. Non-cancellable readers (e.g. a plugin) keep the request alive.
function read(key: string, entry: Picture, signal?: AbortSignal): Promise<string> {
  if (!signal) entry.controller = undefined;
  if (!signal || !entry.controller || entry.url) return entry.promise;
  entry.readers++;
  const abort = () => {
    if (--entry.readers || !entry.controller || entry.url) return;
    if (cache.get(key) === entry) cache.delete(key);
    entry.controller.abort();
  };
  signal.addEventListener("abort", abort, { once: true });
  return entry.promise.finally(() => signal.removeEventListener("abort", abort));
}
/** A URL no longer cached is freed later, not now: an <img> handed it a moment ago may still be loading it. */
function forget(entry: Picture): void {
  heldBytes -= entry.bytes;
  entry.promise.then((u) => {
    setTimeout(() => URL.revokeObjectURL(u), 30_000);
  }, () => {});
}

/** A picture's file as a blob: URL — a JPEG XL as the core's decoding of it (see `JXL_WIDTH`). */
export function blobUrl(path: string, signal?: AbortSignal): Promise<string> {
  return cached(path, s => isJxl(path) ? api.thumb(path, JXL_WIDTH, s) : api.raw(path, s), signal);
}

/** JPEG XL is decoded by the core (jxl-oxide, thumbs.rs), never by the page's engine: Chrome's and Firefox's read none,
 *  WebKit's can stall the page on a large one, Android's WebView has none. The core's PNG at this width (its largest,
 *  kept in its cache) stands for the file wherever a picture is shown. */
const JXL_WIDTH = 2048;
const isJxl = (path: string) => /\.jxl$/i.test(path);

/** A small version of an image (`/api/thumb`, downscaled + cached by the core) as a blob: URL.
 *  Galleries use this: full-size figures (10+ megapixels each) stall the WebView when decoded. */
export function thumbUrl(path: string, width = 320, signal?: AbortSignal): Promise<string> {
  return cached(`${path}\u0000${width}`, s => api.thumb(path, width, s), signal);
}

let pdfQueue: Promise<unknown> = Promise.resolve();

/** A PDF's first page as a picture (a blob: URL, `width` CSS px wide): a library's cover for a paper or a book that has
 *  only its PDF. The core's, kept in its cache; else drawn here (PDFium or pdf.js, loaded on first use), one PDF at a
 *  time so a shelf of them never opens dozens of documents at once; only the first page's bytes are read (by ranges). */
export function pdfThumbUrl(path: string, width = 260, signal?: AbortSignal): Promise<string> {
  return cached(`${path}\u0000pdf${width}`, s => {
    const draw = async () => {
      if (s?.aborted) throw s.reason;
      const blob = await (await import("./pdf-pages")).pageBlob(path, 1, width, "image/jpeg");
      if (!blob) throw new Error("the page did not draw");
      return blob;
    };
    // the core's cover, drawn as the PDF arrived (thumbs.rs `pdf_cover`); drawn here (lib/pdf-pages.ts) only where
    // it has no PDF renderer (a phone's core), one at a time
    return api.thumb(path, width, s).catch(() => {
      if (s?.aborted) throw s.reason;
      const mine = pdfQueue.then(draw, draw);
      pdfQueue = mine.catch(() => {});
      return mine;
    });
  }, signal);
}

/** Synchronous peek for the live-preview resolver (null until the fetch has landed). */
export function blobUrlNow(path: string): string | null {
  return cache.get(path)?.url ?? null;
}
export const warm = blobUrl;

/** Drop every cached file (the page may have missed changes). */
export function invalidateAll(): void {
  const pdfs = new Set<string>();
  for (const [key, entry] of cache) {
    const path = key.split("\u0000")[0];
    if (/\.pdf$/i.test(path)) pdfs.add(path);
    forget(entry);
  }
  cache.clear();
  if (pdfs.size) void import("./pdf-pages").then((m) => pdfs.forEach((path) => m.forgetPdf(path)));
}

/** Drop a cached file (it changed on disk). */
export function invalidate(path: string): void {
  if (/\.pdf$/i.test(path)) void import("./pdf-pages").then((m) => m.forgetPdf(path));
  for (const [k, p] of cache) {
    if (k !== path && !k.startsWith(`${path}\u0000`)) continue; // the file and its thumbnails
    cache.delete(k);
    forget(p); // a pasted picture's own write: its <img> was handed the URL just before
  }
}

const TRANSPARENT = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
export const PLACEHOLDER = TRANSPARENT;

/** Fetch short notes immediately. Long image lists are loaded as the reader
 * approaches them, so opening a note never starts hundreds of file reads. */
export function hydrateImages(root: HTMLElement): () => void {
  const imgs = root.querySelectorAll<HTMLImageElement>("img[data-src]");
  const cleanups = Array.from(imgs, img => loadPicture(img, signal => warm(img.dataset.src!, signal), imgs.length > 6, () => {
    img.classList.add("is-missing");
    img.alt = `missing: ${img.dataset.src}`;
  }));
  return () => { for (const stop of cleanups) stop(); };
}
