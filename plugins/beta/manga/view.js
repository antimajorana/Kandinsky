// Manga — the series and reader pane on the desktop and the web (the library is the Libraries page's Comics, main.js),
// over the same files as the Android screens (android/Library.java): each folder of the library folder is a series, its .cbz files or picture folders the chapters,
// and where you are is in the series' note (its folder's own `<series>/<name>.md`), so the phone and the desktop carry
// on from each other. Screens as Mihon's: Series (Continue, chapters) →
// Reader (paged right to left / left to right / vertical, or webtoon). A .cbz is unzipped here, in the page.
import { suwayomi, isRemote, PAGE_W, engagement } from "./suwayomi.js";

const PICTURE = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
const ZIP = /\.cb[zr7t]$/i; // a chapter archive; only a .cbz is read in the page, the others made into one (helper/helper.ts)
const CBZ = /\.cbz$/i;
const READING = "reading.json";
/** What the pane is opened on to browse the server's sources (main.js's command; on the phone `manga:browse`). */
export const BROWSE = "suwayomi:browse";
/** The pane on the server's own library (Suwayomi's): its own tab, apart from the Libraries page's Comics (what is yours). */
export const SERVER = "suwayomi:library";
const KEEP = 5; // chapters a Suwayomi series keeps for offline at a click // the older place file: read once, the note is written from then on

// ---- where you are, in the series' note: reading_chapter · reading_page · last_read
// · chapter_progress (each chapter's page, or "read": JSON text) · reader_options. The screens keep their shape,
// `{ chapters: { <name>: { read, page } }, last, options }` (android/Library.java the same).
export function readingOf(p) {
  let progress = {};
  try { progress = JSON.parse(String(p.chapter_progress ?? "{}")); } catch { /* hand-edited: what the rest says */ }
  const chapters = Object.fromEntries(Object.entries(progress).map(([name, v]) => [name, v === "read" ? { read: true, page: 0 } : { page: Number(v) || 0 }]));
  const last = p.reading_chapter ? String(p.reading_chapter) : undefined;
  if (last && !chapters[last]?.read) chapters[last] = { ...chapters[last], page: Number(p.reading_page) || 0 };
  let options;
  try { options = p.reader_options ? JSON.parse(String(p.reader_options)) : undefined; } catch { /* left out */ }
  return { chapters, ...(last ? { last } : {}), ...(options ? { options } : {}) };
}
export function readingProps(r) {
  const progress = Object.fromEntries(Object.entries(r.chapters ?? {}).filter(([, c]) => c.read || c.page).map(([name, c]) => [name, c.read ? "read" : c.page]));
  return {
    reading_chapter: r.last ?? null, reading_page: r.last ? String(r.chapters?.[r.last]?.page ?? 0) : null,
    last_read: new Date().toISOString().replace(/\.\d+Z$/, "Z"), chapter_progress: JSON.stringify(progress),
    reader_options: r.options ? JSON.stringify(r.options) : null,
  };
}
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

/** Chapter.natural: digit runs compared as numbers ("ch 9" before "ch 10"), the rest as text. */
export function natural(a, b) {
  const x = a.toLowerCase().match(/\d+|\D+/g) ?? [], y = b.toLowerCase().match(/\d+|\D+/g) ?? [];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const p = x[i], q = y[i];
    const c = /^\d/.test(p) && /^\d/.test(q) ? (BigInt(p) < BigInt(q) ? -1 : BigInt(p) > BigInt(q) ? 1 : 0) : p < q ? -1 : p > q ? 1 : 0;
    if (c) return c;
  }
  return a.length - b.length;
}
/** Library.name: a chapter's key in reading.json, its last path segment (a folder keeps its "/"). */
export const nameOf = (ch) => ch.slice(ch.lastIndexOf("/", ch.length - 2) + 1);
// ---- a .cbz, read in the page: the central directory, then each picture inflated on demand -----------------
/** The zip's pictures, in reading order → [{ name, method, size, at }]; `index` is `kandinsky.zip.index(buf)`. */
export function zipEntries(index) {
  return [...index].filter(([name]) => PICTURE.test(name) && !name.includes("__MACOSX")).map(([name, e]) => ({ name, ...e })).sort((a, b) => natural(a.name, b.name));
}

export default function mount(host, kandinsky) {
  const S = kandinsky.plugin.settings ?? {};
  const folder = String(S.folder || "manga").replace(/^\/+|\/+$/g, "");
  const root = el("div", "manga");
  root.tabIndex = 0;
  host.append(style(), root);
  const stack = []; // the screens under the one shown: Back (Escape, Backspace) goes down one, from the series to the library
  let leave = () => {}; // the shown screen's cleanup (object URLs, observers)
  let gone = false;

  const show = (draw) => { leave(); leave = () => {}; root.replaceChildren(); leave = draw() ?? (() => {}); root.focus({ preventScroll: true }); };
  const push = (screen) => { stack.push(screen); show(screen); };
  const toLibrary = () => kandinsky.openLibrary("comics");
  const back = () => { if (stack.length > 1) { stack.pop(); show(stack.at(-1)); } else toLibrary(); };

  // ---- the library on disk ------------------------------------------------------------------------------
  const entries = (dir) => kandinsky.list(dir).catch(() => []);
  const chapters = (path) => chaptersOf(kandinsky, path);
  const suw = suwayomi(kandinsky, S.suwayomi);
  let remoteTrouble = "";
  /** The folder's series, then the user's Suwayomi library (its chapters asked when a series is opened). */
  async function scan() {
    const out = await seriesIn(kandinsky, folder);
    remoteTrouble = "";
    if (suw.on) try { out.push(...(await suw.library()).sort((a, b) => natural(a.title, b.title))); remoteTrouble = suw.offline; } catch (e) { remoteTrouble = String(e.message ?? e); }
    return out;
  }
  /** A Suwayomi series' chapters and where you are, asked of the server once it is opened. */
  const ready = (s) => (s.remote && !s.chapters ? suw.chapters(s) : Promise.resolve());
  // the series' note: the core says which (its folder's own note); an Kandinsky without `companion`: `<series>/<name>.md`
  const notes = new Map();
  const noteOf = (s) => {
    if (!notes.has(s.path)) notes.set(s.path, Promise.resolve(kandinsky.companion ? kandinsky.companion(`${s.path}/`, { find: true }) : `${s.path}/${s.path.split("/").pop()}.md`).catch(() => `${s.path}/${s.path.split("/").pop()}.md`));
    return notes.get(s.path);
  };
  /** The series' one note by the catalog's rule (its `note` tool, DESIGN-server-libraries §3): found, or made once the
   *  series is yours (`why`: engagement()). A vault series' note is its folder's (made by the core), a server's in the
   *  catalog's Manga folder. Without the catalog, a vault series still gets its folder's note from the core once read. */
  async function thingNote(s, why) {
    const title = s.title ?? s.path.split("/").pop();
    const thing = s.remote ? await suw.thing(s) : { kind: "manga", file: `${s.path}/`, fields: { title } };
    if (!thing) return null;
    try {
      const r = await kandinsky.post("/api/plugins/@catalog/tools/note", { ...thing, ...why });
      if (r?.path) notes.set(s.path, Promise.resolve(r.path));
      return r?.path ?? null;
    } catch {
      if (s.remote || why.why === "opened" || !kandinsky.companion) return null;
      const p = await kandinsky.companion(`${s.path}/`, { find: false, title });
      notes.set(s.path, Promise.resolve(p));
      return p;
    }
  }
  /** A server series' note told where you are (`reading_chapter`, `last_read`; the place itself is the server's), the
   *  note asked for once it is yours and remembered for the pane's life. */
  const remoteNotes = new Map(), remoteTold = new Map();
  async function remoteNote(s, r, why) {
    let note = remoteNotes.get(s.path);
    if (note === null) return; // asked once this pane and none could be made (no catalog, the server out of reach)
    if (note === undefined) {
      if (why.why === "opened") return;
      note = await thingNote(s, why).catch(() => null);
      remoteNotes.set(s.path, note);
      if (!note) return;
    }
    if (!r.last || remoteTold.get(s.path) === r.last) return;
    remoteTold.set(s.path, r.last);
    await kandinsky.writeProperty(note, "reading_chapter", r.last);
    await kandinsky.writeProperty(note, "last_read", new Date().toISOString().replace(/\.\d+Z$/, "Z"));
  }
  const migrated = new Set();
  async function reading(s) {
    if (s.remote) return s.reading ?? {};
    if (!s.dir) return {};
    try {
      const p = await kandinsky.noteProps(await noteOf(s));
      if (p.chapter_progress != null || p.reading_chapter != null) return readingOf(p);
    } catch { /* no note yet */ }
    let old;
    try { old = JSON.parse(await kandinsky.readText(`${s.path}/${READING}`)); } catch { return {}; }
    if (!migrated.has(s.path)) { migrated.add(s.path); void saveReading(s, (r) => Object.assign(r, old), { why: "progress", progress: 1 }); } // into the note once; `kandinsky companions` then retires the file
    return old;
  }
  /** Library.mark / setRead: read again just before writing, so what the phone wrote meanwhile is kept. */
  let writes = Promise.resolve(); // one at a time: two read-change-writes at once would each drop the other's change
  function saveReading(s, change, why = { why: "opened" }) {
    if (s.remote) { // kept here at once, each chapter that changed written back to the server
      const r = (s.reading ??= { chapters: {} }), before = JSON.stringify(r.chapters);
      r.chapters ??= {};
      change(r);
      const was = JSON.parse(before);
      writes = writes.then(() => Promise.all(s.chapters.filter((ch) => JSON.stringify(r.chapters[nameOf(ch)]) !== JSON.stringify(was[nameOf(ch)])).map((ch) => suw.mark(ch, r.chapters[nameOf(ch)]?.page ?? 0, !!r.chapters[nameOf(ch)]?.read))))
        .then(() => remoteNote(s, r, why).catch(() => {}))
        .catch((e) => kandinsky.toast("Manga", `Not saved on Suwayomi: ${e.message ?? e}`, "error"));
      return writes;
    }
    if (!s.dir) return Promise.resolve();
    writes = writes.then(async () => {
      const r = await reading(s);
      r.chapters ??= {};
      change(r);
      // the note made only once the series is yours, by the catalog's rule (never written here)
      const note = (await kandinsky.exists(await noteOf(s)).catch(() => false)) ? await noteOf(s) : await thingNote(s, why);
      if (!note) return;
      for (const [k, v] of Object.entries(readingProps(r))) if (v != null) await kandinsky.writeProperty(note, k, v);
    }).catch((e) => kandinsky.toast("Manga", `Not saved: ${e.message ?? e}`, "error"));
    return writes;
  }
  const isRead = (r, ch) => !!r.chapters?.[nameOf(ch)]?.read;
  const pageOf = (r, ch) => r.chapters?.[nameOf(ch)]?.page ?? 0;
  const unread = (s, r) => (s.remote && !s.chapters ? s.unread : s.chapters.filter((ch) => !isRead(r, ch)).length);

  // ---- a chapter's pages: { count, url(i), done() } --------------------------------------------------------
  async function pages(ch) {
    if (isRemote(ch)) return suw.pages(ch);
    if (ch.endsWith("/")) {
      const pics = (await entries(ch.slice(0, -1))).filter((e) => !e.dir && PICTURE.test(e.name)).map((e) => e.path).sort(natural);
      return { count: pics.length, url: (i) => kandinsky.thumbUrl(pics[i], PAGE_W), done() {} };
    }
    const cbz = CBZ.test(ch) ? ch : (await kandinsky.helper.call("as_cbz", { path: ch }, { timeout: 600 })).path;
    const buf = await (await fetch(await kandinsky.fileUrl(cbz))).arrayBuffer();
    const list = zipEntries(kandinsky.zip.index(buf)), made = new Map();
    return {
      count: list.length,
      url(i) { if (!made.has(i)) made.set(i, kandinsky.zip.blob(buf, list[i]).then((b) => URL.createObjectURL(b))); return made.get(i); },
      done() { for (const p of made.values()) void p.then((u) => URL.revokeObjectURL(u)); made.clear(); },
    };
  }
  /** A cover: the series' cover.* picture (Mihon's convention), else its first chapter's first page. */
  const cover = (s) => (s.remote ? suw.cover(s) : coverOf(kandinsky, s));
  const covers = new Map(); // series path → Promise<url | null>
  const coverFor = (s) => { if (!covers.has(s.path)) covers.set(s.path, cover(s).catch(() => null)); return covers.get(s.path); };

  // ---- Series -------------------------------------------------------------------------------------------
  /** SeriesView.resume: the chapter last read if unfinished, else the first unread one, else the first. */
  function resume(s, r) {
    const i = s.chapters.findIndex((ch) => nameOf(ch) === r.last && !isRead(r, ch));
    if (i >= 0) return [i, pageOf(r, s.chapters[i])];
    const j = s.chapters.findIndex((ch) => !isRead(r, ch));
    return j >= 0 ? [j, pageOf(r, s.chapters[j])] : [0, 0];
  }
  function series(s) {
    const head = el("div", "m-bar");
    // back where it was opened from: the server's library (its own tab), else the Libraries page's Comics
    const backBtn = el("button", "kandinsky-btn", stack.length > 1 ? "‹ Back" : "‹ Library");
    backBtn.title = stack.length > 1 ? "Back to the list it was opened from" : "The comics, on the Libraries page";
    backBtn.onclick = back;
    head.append(backBtn, el("div", "m-title", s.title));
    const top = el("div", "m-series"), pic = el("div", "m-cover big"), img = el("img"), side = el("div", "m-side");
    img.alt = "";
    pic.append(img);
    void coverFor(s).then((u) => { if (u) img.src = u; });
    const count = el("div", "m-count"), go = el("button", "kandinsky-btn primary");
    side.append(el("h2", "", s.title), count, go);
    if (s.remote) {
      const fresh = el("button", "kandinsky-btn", "New chapters?");
      fresh.title = "Ask Suwayomi to look for new chapters at this series' source";
      fresh.onclick = async () => {
        fresh.disabled = true; fresh.textContent = "Looking…";
        try {
          const n = await suw.refresh(s);
          kandinsky.toast("Manga", n ? `${n} new chapter${n === 1 ? "" : "s"} of ${s.title}` : `No new chapters of ${s.title}`, n ? "success" : undefined);
          if (n) { show(() => series(s)); return; }
        } catch (e) { kandinsky.toast("Manga", String(e.message ?? e), "error"); }
        fresh.disabled = false; fresh.textContent = "New chapters?";
      };
      // the next unread chapters fetched now into the plugin's cache, so they read with the server out of reach
      const keep = el("button", "kandinsky-btn", `Keep ${KEEP} for offline`);
      keep.title = `Fetch the pages of the next ${KEEP} unread chapters now: they open without the server`;
      keep.onclick = async () => {
        keep.disabled = true;
        const r = await reading(s), [from] = resume(s, r);
        const next = s.chapters.slice(from).filter((ch) => !isRead(r, ch)).slice(0, KEEP);
        let done = 0;
        try {
          for (const ch of next) {
            keep.textContent = `Keeping ${done + 1} of ${next.length}…`;
            const pg = await suw.pages(ch), all = [...Array(pg.count).keys()];
            for (let i = 0; i < all.length; i += 4) await Promise.all(all.slice(i, i + 4).map((j) => pg.url(j)));
            done++;
          }
          kandinsky.toast("Manga", done ? `${done} chapter${done === 1 ? "" : "s"} of ${s.title} kept for offline` : "Nothing unread to keep", done ? "success" : undefined);
        } catch (e) { kandinsky.toast("Manga", `Kept ${done} of ${next.length}: ${e.message ?? e}`, "error"); }
        keep.disabled = false; keep.textContent = `Keep ${KEEP} for offline`;
      };
      // the unread chapters downloaded by the server itself: kept there, they read even once their source is gone
      const onServer = el("button", "kandinsky-btn", "Download on the server");
      // while the server downloads this series' chapters: how many are left and the one under way, every few seconds
      const queued = el("div", "m-queue");
      queued.hidden = true;
      let watching = 0;
      const watchQueue = () => {
        clearTimeout(watching);
        const look = async () => {
          if (gone || !queued.isConnected) return;
          let q;
          try { q = await suw.queue(); } catch { queued.hidden = true; return; }
          const mine = q.items.filter((i) => i.series === s.remote);
          if (!mine.length) {
            if (!queued.hidden) { queued.hidden = true; await suw.chapters(s).catch(() => {}); }
            return;
          }
          const now = mine.find((i) => i.state === "DOWNLOADING") ?? mine[0];
          const failed = mine.filter((i) => i.state === "ERROR").length;
          queued.hidden = false;
          queued.textContent = `${q.running ? "Downloading on the server" : "Queued on the server (its downloader is stopped)"}: ${mine.length} left · ${now.name} ${Math.round(now.progress * 100)} %${failed ? ` · ${failed} failed` : ""}`;
          watching = setTimeout(look, 3000);
        };
        void look();
      };
      onServer.title = "Queue the unread chapters in Suwayomi's own Downloads: the server keeps them";
      onServer.onclick = async () => {
        onServer.disabled = true;
        try {
          const r = await reading(s), n = await suw.download(s, s.chapters.filter((ch) => !isRead(r, ch)));
          kandinsky.toast("Manga", n ? `${n} chapter${n === 1 ? "" : "s"} of ${s.title} queued in Suwayomi's downloads` : "Every unread chapter is on the server already", n ? "success" : undefined);
          if (n) watchQueue();
        } catch (e) { kandinsky.toast("Manga", String(e.message ?? e), "error"); }
        onServer.disabled = false;
      };
      side.append(fresh, keep, onServer, queued);
      watchQueue(); // a queue started earlier (here or in Suwayomi) shows too
    }
    // the series' one note: opened, made when it has none (asking makes it yours)
    const noteBtn = el("button", "kandinsky-btn", "Its note");
    noteBtn.title = "The series' note in the vault — your review, rating, what you write; made now if it has none";
    noteBtn.onclick = async () => {
      noteBtn.disabled = true;
      const have = !s.remote && (await kandinsky.exists(await noteOf(s)).catch(() => false)) ? await noteOf(s) : await thingNote(s, { why: "asked" }).catch(() => null);
      noteBtn.disabled = false;
      if (have) kandinsky.open(have, undefined, { beside: true });
      else kandinsky.toast("Manga", s.remote && suw.offline ? "Suwayomi cannot be reached: the series' note waits for it." : "No note made: a series' note is the Catalog's (switch the Catalog plugin on).", "error");
    };
    side.append(noteBtn);
    if (s.remote && suw.offline) side.append(el("div", "m-offline", `Suwayomi cannot be reached (${suw.offline}): the chapters as last seen; the ones opened before read from the copies kept.`));
    top.append(pic, side);
    const list = el("div", "m-chapters");
    root.append(head, top, list);
    const draw = (r) => {
      const n = unread(s, r);
      count.textContent = `${s.chapters.length} chapter${s.chapters.length === 1 ? "" : "s"} · ${n ? `${n} unread` : "all read"}`;
      go.textContent = n === s.chapters.length && !r.last ? "Start" : n === 0 ? "Read again" : "Continue";
      go.onclick = () => { const [i, p] = resume(s, r); read(s, i, p); };
      list.replaceChildren();
      s.chapters.forEach((ch, i) => {
        const row = el("button", "m-ch");
        row.classList.toggle("read", isRead(r, ch));
        row.title = "Click: read · right-click: mark read / unread";
        const page = pageOf(r, ch);
        row.append(el("span", "m-ch-name", ch.endsWith("/") ? nameOf(ch).slice(0, -1) : nameOf(ch).replace(ZIP, "")), el("span", "m-ch-at", isRead(r, ch) ? "read" : page ? `page ${page + 1}` : ""));
        if (s.remote && suw.onServer(s, ch)) { const d = el("span", "m-ch-kept", "⤓"); d.title = "Downloaded on the server"; row.lastChild.append(d); }
        row.onclick = () => read(s, i, isRead(r, ch) ? 0 : page);
        row.oncontextmenu = (e) => {
          e.preventDefault();
          const read = !isRead(r, ch);
          void saveReading(s, (x) => { const c = (x.chapters[nameOf(ch)] ??= {}); c.read = read; if (!read) c.page = 0; }, engagement(0, 0, read)).then(refresh);
        };
        list.append(row);
      });
    };
    const refresh = () => reading(s).then((r) => { if (!gone) draw(r); });
    void refresh();
    show.refresh = refresh;
    return () => { show.refresh = null; };
  }

  // ---- Reader -------------------------------------------------------------------------------------------
  /** On the phone the app's own reader takes the chapter (the pen, e-ink paging; it keeps its place itself); here, the
   *  page's. A folder chapter is handed with its trailing slash, which is how the app tells it from any other path. */
  function read(s, i, page) {
    if (!kandinsky.openNative?.(s.chapters[i])) push(() => reader(s, i, page));
  }
  function reader(s, index, start) {
    const mode = String(S.mode || "right to left"), webtoon = mode === "webtoon", rtl = mode === "right to left";
    const fit = String(S.scale || "fit screen").replace(/\s+/g, "-");
    const view = el("div", `m-reader ${webtoon ? "webtoon" : "paged"} ${fit} bg-${String(S.background || "automatic")}`);
    const bar = el("div", "m-bar m-over");
    const backBtn = el("button", "kandinsky-btn", "‹ " + s.title);
    backBtn.onclick = back;
    const where = el("div", "m-title");
    bar.append(backBtn, where);
    const num = el("div", "m-num");
    num.hidden = S.page_number === false;
    root.append(view, bar, num);
    let ch = null, page = 0, saveT = 0, pending = null, barOn = false;
    const setBar = (on) => { barOn = on; bar.classList.toggle("on", on); };
    const label = () => `${nameOf(s.chapters[index]).replace(/\/$/, "").replace(ZIP, "")} · ${page + 1} / ${ch?.count ?? "…"}`;
    // the page shown, saved once the reader rests on it; flushed at once on a chapter change and on leaving
    const flush = () => { clearTimeout(saveT); const f = pending; pending = null; if (f) void saveReading(s, f.change, f.why); };
    const remember = () => {
      clearTimeout(saveT);
      const at = page, of = ch.count, name = nameOf(s.chapters[index]);
      pending = { change: (r) => { const c = (r.chapters[name] ??= {}); c.page = at; if (at >= of - 1) c.read = true; r.last = name; }, why: engagement(at, of, false) };
      saveT = setTimeout(flush, 400);
    };
    // e-ink: a full refresh every N page turns (Mihon's option) clears the ghosts of the last pages
    let turns = 0;
    const every = Number(S.flash_every ?? 1);
    const shown = () => {
      num.textContent = `${page + 1} / ${ch.count}`; where.textContent = label(); remember();
      if (!webtoon && kandinsky.eink?.on && every > 0 && ++turns % every === 0) kandinsky.eink.refresh(); // webtoon: eink.ts refreshes when a scroll rests
    };

    async function open(i, at) {
      flush();
      ch?.done();
      index = i;
      view.replaceChildren(el("div", "kandinsky-empty", "Opening the chapter…"));
      try { ch = await pages(s.chapters[i]); } catch (e) { view.replaceChildren(el("div", "kandinsky-notice error", `This chapter did not open: ${e.message ?? e}`)); return; }
      if (gone) return ch.done();
      if (!ch.count) { view.replaceChildren(el("div", "kandinsky-notice", "This chapter has no pictures.")); return; }
      page = Math.max(0, Math.min(at === -1 ? ch.count - 1 : at, ch.count - 1));
      ink = webtoon ? [] : await readInk();
      view.replaceChildren();
      if (webtoon) strip(); else void draw();
    }
    // the pen's ink over the page (written on the phone: the app's PageInk), kept by the core in the series' note (a
    // block per chapter, pages from 1) and drawn as Kandinsky draws a PDF's marks; an Kandinsky before API 14: none
    const over = el("div", "m-ink");
    let ink = [], inkNote = null;
    const readInk = () => (isRemote(s.chapters[index]) || !kandinsky.marks ? Promise.resolve({ note: null, marks: [] }) : kandinsky.marks(s.chapters[index]))
      .then((r) => { inkNote = r.note; return r.marks; }, () => []);
    function drawInk() {
      over.replaceChildren();
      if (webtoon || !img.naturalWidth || !kandinsky.marksSvg) return;
      Object.assign(over.style, { left: `${img.offsetLeft}px`, top: `${img.offsetTop}px`, width: `${img.offsetWidth}px`, height: `${img.offsetHeight}px` });
      if (ink.some((m) => m.page === page + 1)) over.append(kandinsky.marksSvg(ink, page + 1));
    }
    const offInk = kandinsky.onFilesChanged((paths) => { if (ch && inkNote && paths.includes(inkNote)) void readInk().then((k) => { ink = k; drawInk(); }); });
    const sized = new ResizeObserver(() => drawInk());
    // paged: one picture, the next one fetched ahead
    const img = el("img", "m-page");
    img.alt = "";
    img.onload = () => drawInk();
    sized.observe(view);
    async function draw() {
      if (!img.isConnected) view.replaceChildren(img, over);
      img.src = await ch.url(page);
      view.scrollTop = 0;
      shown();
      if (page + 1 < ch.count) void ch.url(page + 1);
    }
    function turn(d) {
      if (!ch) return;
      if (webtoon) { view.scrollBy({ top: d * view.clientHeight * 0.85 }); return; }
      const p = page + d;
      if (p >= 0 && p < ch.count) { page = p; void draw(); return; }
      if (p < 0 && index > 0) void open(index - 1, -1);
      else if (p >= ch.count && index + 1 < s.chapters.length) void open(index + 1, 0);
      else kandinsky.toast("Manga", p < 0 ? "This is the first chapter." : "That was the last chapter.");
    }
    // webtoon: every picture under the other, the page in view is where you are (one that failed asked again a moment
    // later, while it is still near the view)
    let watch = null;
    function strip() {
      watch?.disconnect();
      const load = new IntersectionObserver((xs) => { for (const x of xs) if (x.isIntersecting) { load.unobserve(x.target); void ch.url(+x.target.dataset.i).then((u) => (x.target.src = u), () => setTimeout(() => load.observe(x.target), 5000)); } }, { root: view, rootMargin: "150% 0px" });
      const at = new IntersectionObserver((xs) => { for (const x of xs) if (x.isIntersecting) { page = +x.target.dataset.i; shown(); } }, { root: view, threshold: 0.5 });
      watch = { disconnect: () => { load.disconnect(); at.disconnect(); } };
      for (let i = 0; i < ch.count; i++) {
        const p = el("img", "m-page");
        p.alt = ""; p.dataset.i = String(i);
        view.append(p); load.observe(p); at.observe(p);
      }
      const goto = view.children[page];
      if (goto) requestAnimationFrame(() => goto.scrollIntoView());
      const next = el("button", "kandinsky-btn m-next", index + 1 < s.chapters.length ? "Next chapter ›" : "The last chapter");
      next.disabled = index + 1 >= s.chapters.length;
      next.onclick = () => void open(index + 1, 0);
      view.append(next);
      shown();
    }

    // Mihon's tap zones, as ReaderView.zone (x, y from 0 to 1): +1 next, -1 previous (left to right), 0 the bar, null nothing
    function zone(x, y) {
      const kind = String(S.taps || "default");
      let t;
      switch (kind) {
        case "off": t = x > 0.33 && x < 0.66 && y > 0.33 && y < 0.66 ? 0 : null; break;
        case "Kindle": t = x < 0.33 ? -1 : x < 0.66 && y < 0.33 ? 0 : 1; break;
        case "edge": t = x < 0.15 || x > 0.85 ? 1 : y > 0.33 && y < 0.66 ? 0 : -1; break;
        case "right and left": t = x < 0.4 ? -1 : x > 0.6 ? 1 : 0; break;
        case "L-shaped": t = (x < 0.33 && y < 0.66) || (y < 0.33 && x < 0.66) ? -1 : x > 0.33 && x < 0.66 && y > 0.33 && y < 0.66 ? 0 : 1; break;
        default: t = x < 0.33 ? -1 : x > 0.66 ? 1 : 0;
      }
      if (mode === "vertical" && kind === "default") t = y < 0.33 ? -1 : y > 0.66 ? 1 : 0;
      if (S.invert_taps && t) t = -t;
      return t;
    }
    view.onclick = (e) => {
      if (webtoon) { setBar(!barOn); return; }
      const r = view.getBoundingClientRect();
      let t = zone((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      if (t === null) return;
      if (t === 0) { setBar(!barOn); return; }
      if (barOn) { setBar(false); return; } // as ReaderView.act: a tap with the bar up only puts it away
      if (rtl) t = -t; // right to left: the left side goes on
      turn(t);
    };
    const keys = (e) => {
      const k = e.key;
      const fwd = rtl ? "ArrowLeft" : "ArrowRight", bwd = rtl ? "ArrowRight" : "ArrowLeft";
      if (k === fwd || k === " " || k === "PageDown" || (!webtoon && k === "ArrowDown")) turn(1);
      else if (k === bwd || k === "PageUp" || (!webtoon && k === "ArrowUp")) turn(-1);
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    root.addEventListener("keydown", keys);
    void open(index, start);
    return () => { flush(); offInk(); sized.disconnect(); root.removeEventListener("keydown", keys); watch?.disconnect(); ch?.done(); };
  }

  // ---- Browse: the server's sources (android/SourcesView.java, SourceView.java, the series' Add to library) ---------
  const bar = (title, backLabel) => {
    const head = el("div", "m-bar"), b = el("button", "kandinsky-btn", backLabel);
    b.onclick = back;
    head.append(b, el("div", "m-title", title));
    return head;
  };
  /** The installed sources by language (the reader's own first, then all-language ones), a filter over their names. */
  function browse() {
    const filter = el("input", "kandinsky-input m-filter");
    filter.placeholder = "Filter the sources…";
    const head = bar("Browse Suwayomi", "‹ Back");
    head.append(filter);
    const list = el("div", "m-sources");
    root.append(head, list);
    const mine = (navigator.language || "en").slice(0, 2).toLowerCase();
    const rank = (lang) => (lang === mine ? 0 : lang === "all" ? 1 : lang === "localsourcelang" ? 2 : 3);
    const words = { all: "All languages", localsourcelang: "On the server" };
    const name = (code) => words[code] ?? (() => { try { return new Intl.DisplayNames([navigator.language || "en"], { type: "language" }).of(code) ?? code; } catch { return code; } })();
    let all = [];
    const draw = () => {
      const f = filter.value.trim().toLowerCase();
      const shown = all.filter((x) => !f || `${x.label} ${x.name}`.toLowerCase().includes(f));
      list.replaceChildren();
      if (!shown.length) { list.append(el("div", "kandinsky-notice", all.length ? "No source by that name." : "No sources: install extensions in Suwayomi.")); return; }
      const langs = [...new Set(shown.map((x) => x.lang))].sort((a, b) => rank(a) - rank(b) || name(a).localeCompare(name(b)));
      for (const lang of langs) {
        list.append(el("h3", "m-lang", name(lang)));
        for (const x of shown.filter((y) => y.lang === lang)) {
          const row = el("button", "m-ch m-source");
          const icon = el("img");
          icon.alt = "";
          if (x.icon) void suw.found({ id: `source-${x.id}`, cover: x.icon }).then((u) => { if (u) icon.src = u; }, () => {});
          row.append(icon, el("span", "m-ch-name", x.label), el("span", "m-ch-at", x.nsfw ? "18+" : ""));
          row.onclick = () => push(() => source(x));
          list.append(row);
        }
      }
    };
    filter.oninput = draw;
    void suw.sources().then((x) => { all = x; if (!gone) draw(); }, (e) => list.append(el("div", "kandinsky-notice", String(e.message ?? e))));
    setTimeout(() => filter.focus(), 0);
  }
  /** The library's order, the phone's setting (`library_order`, `library_descending`): what the server says of a series
   *  here is its title and its unread chapters, so "unread" orders by them, "auto" puts the series with chapters left
   *  first, and the orders the server cannot say here (last read, chapters) fall back to the title. */
  function ordered(list) {
    const by = String(S.library_order ?? "auto"), turn = S.library_descending === true ? -1 : 1;
    const title = (a, b) => natural(a.title, b.title);
    const cmp = by === "unread" ? (a, b) => (b.unread - a.unread) || title(a, b)
      : by === "auto" ? (a, b) => (Number(b.unread > 0) - Number(a.unread > 0)) || title(a, b)
      : title;
    return [...list].sort((a, b) => turn * cmp(a, b));
  }
  /** Suwayomi's library — the server's, not the vault's: its series by category as covers, unread counts, the way
   *  into Browse. A series opened here reads as any; it joins the Libraries page once it is yours (its note). */
  function serverLibrary() {
    const head = bar("Suwayomi", "‹ Comics");
    const go = el("button", "kandinsky-btn", "Browse sources");
    go.onclick = () => push(browse);
    const filter = el("input", "kandinsky-input m-filter");
    filter.placeholder = "Filter the series…";
    // only the series with chapters left to read: a chip beside the filter, as the phone's library has
    const unreadOnly = el("button", "kandinsky-btn", "Unread");
    unreadOnly.title = "Only the series with chapters left to read";
    let onlyUnread = false;
    unreadOnly.onclick = () => { onlyUnread = !onlyUnread; unreadOnly.classList.toggle("on", onlyUnread); draw(); };
    head.append(filter, unreadOnly, go);
    const tabs = el("div", "m-tabs"), grid = el("div", "m-grid");
    root.append(head, tabs, grid);
    let all = [], cat = "";
    const draw = () => {
      const f = filter.value.trim().toLowerCase();
      grid.replaceChildren();
      const shown = ordered(all.filter((x) => (!cat || (x.categories ?? []).includes(cat)) && (!f || x.title.toLowerCase().includes(f)) && (!onlyUnread || x.unread > 0)));
      for (const x of shown) {
        const card = el("button", "m-found"), pic = el("div", "m-cover"), img = el("img");
        img.alt = "";
        pic.append(img);
        void coverFor(x).then((u) => { if (u) img.src = u; });
        card.append(pic, el("div", "m-found-title", x.title), el("div", "m-found-in", x.unread ? `${x.unread} unread` : "all read"));
        card.onclick = () => void ready(x).then(() => push(() => series(x)));
        grid.append(card);
      }
      if (!shown.length) grid.append(el("div", "kandinsky-notice", all.length ? "Nothing matches." : "Nothing in Suwayomi's library yet: Browse sources to add series."));
    };
    const drawTabs = () => {
      tabs.replaceChildren();
      const cats = [...new Set(all.flatMap((x) => x.categories ?? []))];
      if (!cats.length) return;
      for (const [c, label] of [["", "All"], ...cats.map((x) => [x, x])]) {
        const b = el("button", "kandinsky-btn", label);
        b.classList.toggle("on", c === cat);
        b.onclick = () => { cat = c; drawTabs(); draw(); };
        tabs.append(b);
      }
    };
    filter.oninput = draw;
    void suw.library().then((x) => { if (gone) return; all = x.sort((a, b) => natural(a.title, b.title)); drawTabs(); draw(); },
      (e) => grid.append(el("div", "kandinsky-notice", `Suwayomi: ${e.message ?? e}`)));
  }
  /** A source's Popular, Latest or a search, as covers; More asks the next page; a series appears once. */
  function source(src) {
    const head = bar(src.label, "‹ Sources");
    const tabs = el("div", "m-tabs"), q = el("input", "kandinsky-input m-filter");
    q.placeholder = `Search ${src.label}…`;
    const grid = el("div", "m-grid"), more = el("button", "kandinsky-btn m-more", "More");
    root.append(head, tabs, grid, more);
    let type = "POPULAR", page = 0, asked = 0;
    const seen = new Set();
    const load = async () => {
      const mine = ++asked; // an answer for a list left meanwhile is dropped
      more.disabled = true; more.textContent = "Loading…";
      try {
        const r = await suw.listing(src.id, type, page + 1, q.value);
        if (mine !== asked || gone) return;
        page++;
        for (const m of r.mangas) {
          if (seen.has(m.id)) continue;
          seen.add(m.id);
          const card = el("button", "m-found"), pic = el("div", "m-cover"), img = el("img");
          img.alt = "";
          pic.append(img);
          void suw.found(m).then((u) => { if (u) img.src = u; }, () => {});
          card.append(pic, el("div", "m-found-title", m.title));
          if (m.inLibrary) card.append(el("div", "m-found-in", "In your library"));
          card.onclick = () => push(() => found(m.id));
          grid.append(card);
        }
        more.hidden = !r.more;
        if (!seen.size) grid.append(el("div", "kandinsky-notice", type === "SEARCH" ? "Nothing found." : "This source lists nothing."));
      } catch (e) { if (mine === asked) grid.append(el("div", "kandinsky-notice", String(e.message ?? e))); }
      more.disabled = false; more.textContent = "More";
    };
    const restart = (t) => { type = t; page = 0; seen.clear(); grid.replaceChildren(); more.hidden = true; for (const b of tabs.querySelectorAll("button")) b.classList.toggle("on", b.dataset.type === t); if (t !== "SEARCH" || q.value.trim()) void load(); };
    for (const [t, label] of [["POPULAR", "Popular"], ...(src.latest ? [["LATEST", "Latest"]] : [])]) {
      const b = el("button", "kandinsky-btn", label);
      b.dataset.type = t;
      b.onclick = () => restart(t);
      tabs.append(b);
    }
    tabs.append(q);
    q.onkeydown = (e) => { if (e.key === "Enter" && q.value.trim()) { e.stopPropagation(); restart("SEARCH"); } };
    more.onclick = () => void load();
    restart("POPULAR");
  }
  /** A series found in a source: who made it, how it stands, its description; Add to library (or Remove), then Read. */
  function found(id) {
    const head = bar("…", "‹ Back");
    const top = el("div", "m-series"), pic = el("div", "m-cover big"), img = el("img"), side = el("div", "m-side");
    img.alt = "";
    pic.append(img);
    top.append(pic, side);
    const about = el("p", "m-about");
    root.append(head, top, about);
    side.append(el("div", "m-count", "Asking the server…"));
    const draw = (d) => {
      head.querySelector(".m-title").textContent = d.title;
      const who = [d.author, d.artist && d.artist !== d.author ? d.artist : ""].filter(Boolean).join(", ");
      side.replaceChildren(el("h2", "", d.title), el("div", "m-count", [who, d.status, d.source, d.chapters ? `${d.chapters} chapter${d.chapters === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")));
      const add = el("button", d.inLibrary ? "kandinsky-btn" : "kandinsky-btn primary", d.inLibrary ? "Remove from library" : "Add to library");
      add.onclick = async () => {
        add.disabled = true;
        try {
          await suw.setInLibrary(d.id, !d.inLibrary);
          d.inLibrary = !d.inLibrary;
          kandinsky.toast("Manga", d.inLibrary ? `${d.title} is in your library` : `${d.title} left your library`, "success");
          draw(d);
        } catch (e) { kandinsky.toast("Manga", String(e.message ?? e), "error"); add.disabled = false; }
      };
      side.append(add);
      if (d.inLibrary) {
        // its categories, as the phone's Add to library asks them: a chip each, on or off at a click
        const cats = el("div", "m-cats");
        side.append(cats);
        void suw.categories().then((all) => {
          for (const c of all) {
            const chip = el("button", "kandinsky-btn m-cat", c.name);
            const paint = () => { chip.classList.toggle("on", d.categories.includes(c.id)); chip.setAttribute("aria-pressed", String(d.categories.includes(c.id))); };
            chip.title = "In this category or not (Suwayomi's categories: the library's tabs)";
            chip.onclick = async () => {
              const on = !d.categories.includes(c.id);
              try { await suw.setCategory(d.id, c.id, on); d.categories = on ? [...d.categories, c.id] : d.categories.filter((x) => x !== c.id); paint(); }
              catch (e) { kandinsky.toast("Manga", String(e.message ?? e), "error"); }
            };
            paint();
            cats.append(chip);
          }
        }, () => {});
        const go = el("button", "kandinsky-btn primary", "Read");
        go.onclick = () => void scan().then((all) => {
          const s = all.find((x) => x.remote === d.id);
          if (s) void ready(s).then(() => push(() => series(s)));
          else kandinsky.toast("Manga", `${d.title} is not in the library the server lists yet.`, "error");
        });
        side.append(go);
      }
      about.textContent = [d.genres.join(", "), d.description].filter(Boolean).join("\n\n");
    };
    void suw.details(id).then((d) => {
      if (gone) return;
      if (d.cover) void suw.found({ id: d.id, cover: d.cover }).then((u) => { if (u) img.src = u; }, () => {});
      draw(d);
    }, (e) => side.replaceChildren(el("div", "kandinsky-notice", String(e.message ?? e))));
  }

  root.addEventListener("keydown", (e) => {
    if ((e.key === "Escape" || e.key === "Backspace") && stack.length > 1 && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); back(); show.refresh?.(); }
  });

  // what the pane was opened on: a .cbz ("Open with…") reads it at once, its series under it
  if (kandinsky.path && ZIP.test(kandinsky.path)) {
    const dir = kandinsky.path.slice(0, kandinsky.path.lastIndexOf("/"));
    void chapters(dir).then((list) => {
      const inSeries = list.includes(kandinsky.path);
      const s = inSeries ? { path: dir, title: dir.split("/").pop(), chapters: list, dir: true } : { path: kandinsky.path, title: kandinsky.path.split("/").pop().replace(ZIP, ""), chapters: [kandinsky.path], dir: false };
      stack.push(() => series(s));
      void reading(s).then((r) => push(() => reader(s, s.chapters.indexOf(kandinsky.path), isRead(r, kandinsky.path) ? 0 : pageOf(r, kandinsky.path))));
    });
  } else if (kandinsky.arg === SERVER) { // the server's library, its own tab (the Comics library's Suwayomi button)
    if (suw.on) push(serverLibrary);
    else root.append(el("div", "kandinsky-notice", "No Suwayomi server set: Settings → Plugins → Manga."));
  } else if (kandinsky.arg === BROWSE) { // Browse Suwayomi's sources (the command, the series screen's +)
    if (suw.on) push(browse);
    else root.append(el("div", "kandinsky-notice", "No Suwayomi server set: Settings → Plugins → Manga."));
  } else if (kandinsky.arg) { // a series of the Libraries page's Comics
    void scan().then((all) => {
      const s = all.find((x) => x.path === kandinsky.arg);
      if (s) void ready(s).then(() => push(() => series(s)));
      else root.append(el("div", "kandinsky-notice", remoteTrouble ? `Suwayomi: ${remoteTrouble}` : `No series “${kandinsky.arg}” any more.`));
    });
  } else {
    // no series (a tab kept from an older version): the library is the Libraries page's
    toLibrary();
    kandinsky.pane?.close();
  }
  return () => { gone = true; leave(); };
}

function style() {
  const s = document.createElement("style");
  s.textContent = `
  .manga { position: relative; height: 100%; overflow: auto; outline: none; background: var(--bg); color: var(--text); font-size: calc(13px * var(--ui-scale, 1)); }
  .manga .m-bar { display: flex; align-items: center; gap: 10px; padding: 8px 14px; border-bottom: 1px solid var(--border); position: sticky; top: 0; background: var(--bg); z-index: 2; }
  .manga .m-title { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .manga .m-bar:not(.m-over) .m-title { font: 500 1.5em/1.2 var(--journal-serif, Georgia, serif); letter-spacing: -.025em; color: var(--journal-ink, var(--heading, var(--text))); }
  .manga .m-cover { position: relative; aspect-ratio: 2 / 3; border-radius: 8px; overflow: hidden; background: var(--bg-elev); box-shadow: 0 0 0 1px var(--border); }
  .manga .m-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .manga .m-cover img:not([src]) { visibility: hidden; }
  .manga .m-series { display: flex; gap: 18px; padding: 18px; align-items: flex-end; }
  .manga .m-cover.big { width: 140px; flex: none; }
  .manga .m-side { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .manga .m-side > :is(h2, .m-count, .m-offline) { flex-basis: 100%; }
  .manga .m-side h2 { margin: 0 0 6px; font: 500 1.7em/1.2 var(--journal-serif, Georgia, serif); letter-spacing: -.025em; color: var(--journal-ink, var(--heading, var(--text))); }
  .manga .m-count { color: var(--text-muted); margin-bottom: 12px; }
  .manga .m-chapters { display: flex; flex-direction: column; padding: 0 10px 20px; }
  .manga .m-ch { display: flex; justify-content: space-between; gap: 12px; padding: 10px 8px; border: 0; border-bottom: 1px solid var(--border); background: none; color: var(--text); font: inherit; text-align: left; cursor: pointer; }
  .manga .m-ch:hover { background: var(--bg-hover); }
  .manga .m-ch.read .m-ch-name { color: var(--text-faint); }
  .manga .m-ch-at { color: var(--text-muted); white-space: nowrap; }
  .manga .m-queue { color: var(--text-muted); font-size: .92em; font-variant-numeric: tabular-nums; max-width: 260px; }
  .manga .m-filter { flex: 1; min-width: 120px; max-width: 320px; margin-left: auto; }
  .manga .m-sources { padding: 4px 14px 18px; display: flex; flex-direction: column; }
  .manga .m-lang { margin: 14px 0 4px; font-size: 0.85em; text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted); }
  .manga .m-source { align-items: center; justify-content: flex-start; }
  .manga .m-source img { width: 28px; height: 28px; border-radius: 6px; flex: none; object-fit: cover; }
  .manga .m-source img:not([src]) { visibility: hidden; }
  .manga .m-source .m-ch-name { flex: 1; }
  .manga .m-tabs { display: flex; gap: 6px; padding: 10px 14px; align-items: center; flex-wrap: wrap; }
  .manga .m-tabs .on { background: var(--journal-wash, var(--accent-soft)); border-color: var(--journal-green, var(--accent)); color: var(--journal-green, var(--accent)); }
  .manga .m-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 14px; padding: 4px 14px 14px; }
  .manga .m-found { display: flex; flex-direction: column; gap: 6px; padding: 0; border: 0; background: none; color: var(--text); font: inherit; text-align: left; cursor: pointer; }
  .manga .m-found-title { font-size: 0.92em; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .manga .m-found-in { font-size: 0.8em; color: var(--accent); }
  .manga .m-cats { display: flex; flex-wrap: wrap; gap: 6px; flex-basis: 100%; }
  .manga .m-cat.on { background: var(--accent-soft); border-color: var(--accent); }
  .manga .m-more { margin: 0 14px 18px; }
  .manga .m-about { padding: 0 18px 18px; margin: 0; white-space: pre-wrap; color: var(--text-muted); max-width: 70ch; line-height: 1.5; }
  .manga .m-ch-kept { color: var(--accent); margin-left: 6px; font-size: 0.95em; }
  .manga .m-reader { position: absolute; inset: 0; overflow: auto; display: flex; align-items: center; justify-content: center; background: var(--bg); }
  .manga .m-reader.bg-black { background: #000; } .manga .m-reader.bg-white { background: #fff; } .manga .m-reader.bg-grey { background: #888; }
  .manga .m-reader.webtoon { flex-direction: column; justify-content: flex-start; }
  .manga .m-ink { position: absolute; pointer-events: none; }
  .manga .m-reader.webtoon .m-page { width: min(100%, 900px); min-height: 40vh; display: block; }
  .manga .m-reader.paged.fit-screen .m-page { max-width: 100%; max-height: 100%; object-fit: contain; }
  .manga .m-reader.paged.fit-width { align-items: flex-start; } .manga .m-reader.paged.fit-width .m-page { width: 100%; }
  .manga .m-reader.paged.fit-height .m-page { height: 100%; }
  .manga .m-next { margin: 20px auto 40px; }
  .manga .m-over { position: absolute; left: 0; right: 0; top: 0; visibility: hidden; }
  .manga .m-over.on { visibility: visible; }
  .manga .m-num { position: absolute; bottom: 6px; left: 50%; transform: translateX(-50%); padding: 1px 8px; border-radius: 6px; background: var(--bg-elev); color: var(--text-muted); font-size: .9em; pointer-events: none; }
  .manga .kandinsky-notice { margin: 18px; }
  .manga .m-offline { color: var(--text-muted); font-size: .85em; max-width: 42ch; }
  `;
  return s;
}

/** A series' chapters: its .cbz files and picture folders; a folder of pictures alone is one chapter. */
export async function chaptersOf(kandinsky, path) {
  const list = await kandinsky.list(path).catch(() => []), out = [];
  let pictures = false;
  for (const e of list) {
    if (e.dir) out.push(e.path + "/");
    else if (ZIP.test(e.name)) out.push(e.path);
    else if (PICTURE.test(e.name)) pictures = true;
  }
  if (!out.length && pictures) out.push(path + "/");
  return out.sort(natural);
}

/** The library folder's series: each folder holding chapters, and each loose .cbz. */
/** A vault series' cover: its folder's own cover picture, else its first chapter's first page (a .cbz's drawn by the
 *  core's thumbnails). */
export async function coverOf(kandinsky, s) {
  const list = (dir) => kandinsky.list(dir).catch(() => []);
  const own = s.dir && (await list(s.path)).find((e) => !e.dir && /^cover\.(jpe?g|png|webp)$/i.test(e.name));
  if (own) return kandinsky.thumbUrl(own.path, 300);
  const ch = s.chapters[0];
  if (!ch.endsWith("/")) return CBZ.test(ch) ? kandinsky.thumbUrl(ch, 300) : null;
  const first = (await list(ch.slice(0, -1))).filter((e) => !e.dir && PICTURE.test(e.name)).map((e) => e.path).sort(natural)[0];
  return first ? kandinsky.thumbUrl(first, 300) : null;
}

export async function seriesIn(kandinsky, folder) {
  const out = [];
  if (kandinsky.exists && !(await kandinsky.exists(folder))) return out; // a vault with only Suwayomi: no 404 for the folder
  for (const e of await kandinsky.list(folder).catch(() => [])) {
    if (e.dir) { const ch = await chaptersOf(kandinsky, e.path); if (ch.length) out.push({ path: e.path, title: e.name, chapters: ch, dir: true }); }
    else if (ZIP.test(e.name)) out.push({ path: e.path, title: e.name.replace(ZIP, ""), chapters: [e.path], dir: false });
  }
  return out.sort((a, b) => natural(a.title, b.title));
}
