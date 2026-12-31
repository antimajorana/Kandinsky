<script module lang="ts">
  import { releaseCanvases } from "../lib/release-canvases";
  import { loadRaw, save, saveRaw } from "../lib/prefs";
  import { pdfPosKey, pdfPosition } from "../lib/pdf-position";
  import { beforeReaderMove } from "../lib/file-progress";
  import { notedPlace, readingNote, writePlace } from "../lib/pdf-reading";
  import { superOf } from "../lib/keys";
  let lastUsed: HTMLElement | null = null; // the PDF pane the pointer was last in (see onWin below)
</script>

<script lang="ts">
  import { errText } from "../lib/text";
  import { attachPan } from "../lib/pdf-pan";
  import { shownName } from "../lib/paths";
  // PDF reader + annotator on PDFium (lib/pdf-reader.ts): highlight (H, or H over selected text), pen/stylus ink (P),
  // text note (T), select (V/Esc), eraser (E), undo (Ctrl+Z), find (Ctrl+F), outline and page thumbnails, zoom
  // (Ctrl+= / Ctrl+- / Ctrl+0), dark pages (D), reopens at the last page read. Marks are saved as they are made into
  // the PDF's companion drawing (lib/pdf-tools.ts); "to notes" extracts them to markdown.
  import { pdfPages } from "../lib/registry";
  import { tellWhere } from "../lib/where.svelte";
  import { MARK_ID } from "../lib/note-anchor";
  import { flushSync, onMount } from "svelte";
  import type { PaneProps } from "../lib/dock";
  import { currentPaneSpec } from "../lib/dock-instance";
  import { openReader, type OutlineItem, type Reader, type Zoom } from "../lib/pdf-reader";
  import { attachTools, COLORS, type ToolName, type Tools } from "../lib/pdf-tools";
  import { attachPdfMarks, markAt, recoloured, reworded, STAMPS, type Mark, type MarksView, type Stamp } from "../lib/pdf-marks";
  import PdfMarkBar from "../components/PdfMarkBar.svelte";
  import { api, ApiError } from "../lib/api";
  import { exportWithMarks } from "../lib/pdf-export";
  import { ensureNoteOf, notesBeside } from "../lib/papers";
  import { placeLink, type PdfPlace } from "../lib/pdf-place";
  import { copy, partMenu } from "../lib/app-menu";
  import { pressedByHand } from "../lib/menu";
  import Icon from "../components/Icon.svelte";
  import PdfThumbs from "../components/PdfThumbs.svelte";
  import PdfMarksList from "../components/PdfMarksList.svelte";
  import LinkedNoteMargin from "../components/LinkedNoteMargin.svelte";
  import type { HoverPreviewCard } from "../components/Popover.svelte";
  import { buildCardData } from "../lib/preview";
  import { settings } from "../lib/settings.svelte";
  import { chosenEngine, engine, otherEngine, type EngineName } from "../lib/pdf-engine";
  import { extractArxivId, insertIntoActiveNote } from "../lib/editor-insert-bus";
  import { toast } from "../lib/state.svelte";

  let { spec, panel }: PaneProps<"pdf"> = $props();
  let paperArxiv = $state<string | null>(null);
  const pathArxiv = $derived(extractArxivId(spec.path));
  const arxivId = $derived(pathArxiv ?? paperArxiv);
  $effect(() => {
    const p = spec.path.replaceAll("\\", "/");
    if (extractArxivId(p)) { paperArxiv = null; return; }
    let live = true;
    const dir = p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
    void api.refs().then((list) => {
      if (!live) return;
      const match = list.find((x) => x.pdf?.replaceAll("\\", "/") === p || (dir !== "" && x.dir === dir));
      paperArxiv = match?.arxiv ?? null;
    }, () => {});
    return () => { live = false; };
  });
  let selPassage = $state(""), selPage = $state(1), selAt = $state<{ left: number; top: number } | null>(null);
  let container: HTMLDivElement;
  let r = $state.raw<Reader | null>(null); // raw: the reader holds DOM and workers, not state
  let tools: Tools | null = null;
  let error = $state("");
  // one engine for this document: Settings' choice, or the other one when asked after it could not open the file
  let engineName = $state<EngineName>(chosenEngine());
  const ENGINE_LABEL: Record<EngineName, string> = { pdfium: "PDFium", pdfjs: "pdf.js" };
  let pages = $state(0);
  let pageInput = $state("1");
  let scaleLabel = $state("Fit");
  let tool = $state<ToolName>("select");
  // Starting values come from Settings → [pdf]; the toolbar changes them for this pane only.
  const pdfCfg = () => settings.config?.pdf;
  let color = $state<string>(COLORS[pdfCfg()?.color ?? "yellow"]);
  let thickness = $state(pdfCfg()?.ink_thickness ?? 2);
  const ZOOM = { "page-width": "page-width", "page-fit": "page-fit", actual: 1 } as const;
  const openZoom = (): Zoom => ZOOM[pdfCfg()?.open_zoom ?? "page-width"];
  let status = $state("");
  let readerWidth = $state(0);
  let marginNote = $state<string | null>(null);
  let marginCard = $state.raw<HoverPreviewCard | null>(null);
  let marginFailed = $state(false);
  let openingMargin = $state(false);
  let annotateOpen = $state(false);
  let readerMenu: HTMLDetailsElement;
  function closeReaderMenu(focus = false) {
    readerMenu.open = false;
    if (focus) readerMenu.querySelector("summary")?.focus();
  }
  async function readCompanion(): Promise<void> {
    if (openingMargin) return;
    if (marginNote) { closeMargin(); return; }
    openingMargin = true;
    try {
      const note = marks?.note() ?? await readingNote(spec.path);
      if (disposed || !panel.isActive) return;
      if (!note) { flash("This PDF has no companion note yet"); return; }
      readingAt = Promise.resolve(note);
      marginNote = note;
      marginFailed = false;
      marginCard = await buildCardData({ kind: "file", path: note });
      marginFailed = !marginCard;
    } catch { marginFailed = true; }
    finally { openingMargin = false; }
  }
  function closeMargin(): void {
    if (document.activeElement?.closest(".margin-column")) readerMenu.querySelector("summary")?.focus({ preventScroll: true });
    marginNote = null;
    marginCard = null;
  }
  let findOpen = $state(false);
  let spread = $state(false);
  // a link to this page, or to the selected passage by its words (lib/pdf-place.ts)
  async function copyLink() {
    const sel = (await r?.selection()) ?? [];
    await copyPlace(sel.length ? { page: sel[0].page, quote: sel.map((s) => s.text).join(" ") } : { page: current || 1 });
  }
  /** A link to a place of this PDF on the clipboard, said in the bar (the link itself when the clipboard refuses). */
  async function copyPlace(place: PdfPlace) {
    const link = placeLink(spec.path, place);
    const what = place.quote ? "the selected passage" : place.annotation ? "the mark" : `page ${place.page}`;
    try { await navigator.clipboard.writeText(link); flash(`Link to ${what} copied`); }
    catch { flash(link, 8000); }
  }

  /** A page's right-click: the selection's marks and links, the mark under the pointer, the page's link and bookmark,
   *  then the PDF's file rows. Off the pages, the pane's own menu (pane-menu.ts). */
  async function pageMenu(e: MouseEvent) {
    const at = r?.pageAt(e.clientX, e.clientY);
    if (!r || !at || pressedByHand()) return;
    e.preventDefault(); // now: what follows waits on the reader
    const sel = await r.selection();
    const [x, y] = await r.toPagePoint(at.n, at.X, at.Y).catch(() => [NaN, NaN]);
    const hit = marks && Number.isFinite(x) ? markAt(marks.marks(), at.n, x, y) : null;
    const hasBookmark = !!marks?.marks().some((m) => m.page === at.n && m.kind === "bookmark");
    const words = sel.map((s) => s.text).join(" ");
    const textRows = sel.length ? [
      { label: "Highlight", icon: "highlighter" as const, hint: "H", run: () => void tools?.markSelection("highlight") },
      { label: "Underline", hint: "U", run: () => void tools?.markSelection("underline") },
      { label: "Strike through", hint: "X", run: () => void tools?.markSelection("strike") },
      "sep" as const,
      { label: "Copy", icon: "copy" as const, hint: "Ctrl+C", run: () => void copy(words) },
      { label: "Copy link to the passage", icon: "link" as const, run: () => void copyPlace({ page: sel[0].page, quote: words }) },
      "sep" as const,
    ] : [];
    const markRows = hit ? [
      { label: "Copy link to the mark", icon: "link" as const, run: () => void copyPlace({ page: at.n, annotation: hit.id }) },
      { label: "Delete the mark", icon: "trash" as const, danger: true, run: () => void tools?.remove(hit.id) },
      "sep" as const,
    ] : [];
    partMenu(e, [
      ...textRows, ...markRows,
      { label: `Copy link to page ${at.n}`, icon: "link", run: () => void copyPlace({ page: at.n }) },
      { label: hasBookmark ? `Take page ${at.n}'s bookmark away` : `Bookmark page ${at.n}`, icon: "bookmark", hint: "B",
        run: () => void toggleBookmark(at.n) },
    ], spec.path);
  }
  let rotation = $state(0);
  const rotate = () => { r?.rotate(); rotation = r?.rotation ?? 0; };
  const toggleSpread = () => { spread = !spread; r?.setSpread(spread); };
  let findQ = $state("");
  let findInfo = $state("");
  let outlineOpen = $state(false);
  let side = $state<"outline" | "pages" | "marks">("outline");
  let current = $state(1);
  let dark = $state(loadRaw("kandinsky.pdf.dark") === "1");
  let outline = $state.raw<OutlineItem[]>([]);
  // older marks, in the PDF's companion drawing: shown and erasable until moved into the note (`kandinsky pdf-marks migrate`)
  let marks: MarksView | null = null;
  let findInput = $state<HTMLInputElement | null>(null);

  // per-viewer conveniences (which page, which zoom, dark pages): browser storage, never required
  const posKey = () => pdfPosKey(spec.path);
  let moved = false;
  let posTimer = 0;
  const positionOf = (reader: Reader) => ({ ...reader.where(), scale: String(reader.zoom), t: Date.now() });
  let latestPosition: ReturnType<typeof positionOf> | null = null;
  function writePosition(): void {
    posTimer = 0;
    if (!latestPosition) return;
    const position = latestPosition;
    latestPosition = null;
    save(posKey(), position);
    notePlace(position.page);
    if (panel.isActive) tellWhere({ path: spec.path, page: position.page });
  }
  function rememberPosition() {
    if (moved || !r || !container?.clientWidth) return; // hidden: nothing being read to remember
    latestPosition = positionOf(r);
    clearTimeout(posTimer);
    posTimer = window.setTimeout(() => {
      if (r && container?.clientWidth) latestPosition = positionOf(r);
      writePosition();
    }, 400);
  }
  // where you are, also in the PDF's note when it has one (lib/pdf-reading.ts): a page held a while, then written once
  let readingAt: Promise<string | null> | null = null;
  const noteOfPdf = () => {
    const note = marks?.note();
    return note ? Promise.resolve(note) : (readingAt ??= readingNote(spec.path));
  };
  let noteTimer = 0, notedPage = 0, pendingPage = 0;
  let placeWrite = Promise.resolve();
  const NOTE_AFTER_MS = 8000; // a page turned past, not read, is not written
  function notePlace(page: number) {
    pendingPage = page;
    clearTimeout(noteTimer);
    noteTimer = window.setTimeout(flushPlace, NOTE_AFTER_MS);
  }
  function flushPlace() {
    clearTimeout(noteTimer); noteTimer = 0;
    const page = pendingPage, total = r?.pages ?? 0;
    if (!page) return;
    placeWrite = placeWrite.then(async () => {
      if (page === notedPage) return;
      const note = await noteOfPdf();
      if (!note) return;
      await writePlace(note, page, total);
      notedPage = page;
    }).catch(() => {});
  }
  /** The page and zoom this PDF was left at (the zoom saved as "page-width", "page-fit" or a number). */
  function savedPosition(): { page?: number; y?: number | null; zoom?: Zoom } {
    try {
      const pos = pdfPosition(spec.path);
      const z = pos.scale === "page-width" || pos.scale === "page-fit" ? pos.scale : Number(pos.scale) > 0 ? Number(pos.scale) : undefined;
      return { ...(pos.page ? { page: pos.page, y: typeof pos.y === "number" ? pos.y : null } : {}), ...(z !== undefined ? { zoom: z } : {}) };
    } catch { return {}; }
  }
  function toggleDark() { dark = !dark; saveRaw("kandinsky.pdf.dark", dark ? "1" : "0"); }
  function toggleSide(which: "outline" | "pages" | "marks") { if (outlineOpen && side === which) outlineOpen = false; else { side = which; outlineOpen = true; } }

  function flash(s: string, ms = 2500) { status = s; setTimeout(() => { if (status === s) status = ""; }, ms); }

  // the eraser: the note's mark under the click taken out (lib/pdf-marks.ts)
  let erasing = $state(false);
  function erase(on = !erasing) { erasing = on; if (on) pick("select", false); }
  async function eraseClick(e: MouseEvent) {
    if (!erasing || !r) return;
    const at = r.pageAt(e.clientX, e.clientY);
    if (!at) return;
    e.preventDefault(); e.stopPropagation();
    try {
      const [x, y] = await r.toPagePoint(at.n, at.X, at.Y), hit = marks && markAt(marks.marks(), at.n, x, y);
      if (hit) { await tools?.remove(hit.id); return; } // undo brings it back
      flash("No mark there");
    } catch (err) { flash(`Not erased: ${errText(err)}`, 5000); }
  }

  function pick(t: ToolName, stopErasing = true) {
    if (stopErasing) erasing = false;
    tool = t;
    tools?.setTool(t);
    tools?.setColor(color);
    tools?.setThickness(thickness);
    tools?.setStamp(stamp);
  }
  function pickColor(c: string) { color = c; tools?.setColor(c); }
  let stamp: Stamp = $state("check");
  function pickStamp(s: Stamp) { stamp = s; tools?.setStamp(s); }

  // the page's bookmark (B): one mark of its own, listed with the others in the note
  let bookmarked = $state(false), markList = $state<readonly Mark[]>([]);
  const seeBookmark = () => { bookmarked = !!marks?.marks().some((m) => m.page === current && m.kind === "bookmark"); };
  const marksChanged = (ms: readonly Mark[]) => {
    markList = ms;
    seeBookmark();
    if (picked) { picked = ms.find((m) => m.id === picked!.id && m.kind !== "deleted") ?? null; if (!picked) tools?.select(null); placeBarSoon(); }
  };

  // the picked mark's bar (the select tool's click): under the mark, over it near the bottom
  let picked = $state.raw<Mark | null>(null), barAt = $state<{ left: number; top: number } | null>(null), wrap = $state<HTMLElement | null>(null);
  function placeBar() {
    const g = picked && container?.querySelector(`svg.kandinsky-marks [data-mark="${picked.id}"]`);
    if (!g || !wrap) { barAt = null; return; }
    const b = g.getBoundingClientRect(), w = wrap.getBoundingClientRect();
    const below = b.bottom - w.top + 8, above = b.top - w.top - 44;
    barAt = { left: Math.max(150, Math.min(w.width - 150, b.left + b.width / 2 - w.left)), top: below + 40 > w.height && above > 0 ? above : below };
  }
  // the marks are drawn again after a save: the bar finds its mark once they are
  const placeBarSoon = () => { requestAnimationFrame(placeBar); setTimeout(placeBar, 250); };
  const unpick = () => tools?.select(null);
  /** A mark clicked in the Marks list: its page shown, the mark picked (its bar) and blinking. */
  let markPick = 0;
  function pickFromList(m: Mark, y: number | null) {
    const request = ++markPick;
    const wanted = () => request === markPick && outlineOpen && side === "marks";
    r?.goto(m.page, y);
    void marks?.flash(m.id, wanted).then((ok) => { if (ok && wanted() && tool === "select" && !erasing) { tools?.select(m.id); placeBarSoon(); } });
  }
  const editPicked = (next: Mark) => { void tools?.edit(next); };
  function deletePicked() {
    if (!picked || !tools) return;
    const id = picked.id;
    tools.select(null);
    void tools.remove(id).then((removed) => { if (removed) flash("Mark deleted — Ctrl+Z brings it back"); });
  }
  async function toggleBookmark(page = current) {
    if (!tools) return;
    const before = !!marks?.marks().some((m) => m.page === page && m.kind === "bookmark");
    const after = await tools.toggleBookmark(page);
    seeBookmark();
    if (after !== before) flash(after ? `Page ${page} bookmarked` : "Bookmark taken away");
  }

  // Settings → PDF → "export on save": the note follows the marks, a moment after the last one
  let exportTimer = 0;
  function saved() {
    if (!pdfCfg()?.export_on_save) return;
    clearTimeout(exportTimer);
    // non-zero while an export is due; closing, the pane exports once its last marks are saved
    exportTimer = disposed ? -1 : window.setTimeout(() => { exportTimer = 0; void toNotes(); }, 2000);
  }

  function buildAnnotationsMarkdown(existingText: string, pdfName: string, lines: string[]): string {
    const normText = existingText.replace(/\r\n/g, "\n");
    const marksFenceRe = /(?:^|\n)(```pdf-marks[ \t]*\n(?:[\s\S]*?\n)?```[ \t]*(?:\n[ \t]*)*)$/;
    const fenceMatch = marksFenceRe.exec(normText);
    const body = fenceMatch ? normText.slice(0, normText.length - fenceMatch[1].length) : normText;
    const trailingMarks = fenceMatch ? fenceMatch[1].replace(/[ \t\n]+$/, "") : "";
    const section = `<!-- kandinsky:annotations -->\n## Annotations — ${pdfName}\n\n${lines.join("\n") || "_none yet_"}\n<!-- /kandinsky:annotations -->`;
    const annBlockRe = /<!-- (?:kandinsky|atlas):annotations -->[\s\S]*?<!-- \/(?:kandinsky|atlas):annotations -->/;
    let nextBody: string;
    if (annBlockRe.test(body)) {
      nextBody = body.replace(annBlockRe, () => section).replace(/\s+$/, "");
    } else {
      const trimmedBody = body.replace(/\s+$/, "");
      nextBody = trimmedBody ? `${trimmedBody}\n\n${section}` : section;
    }
    if (trailingMarks) {
      return `${nextBody}\n\n${trailingMarks}\n`;
    }
    return `${nextBody}\n`;
  }

  async function toNotes() {
    try {
      await ensureNoteOf(spec.path); // a paper's note starts with its properties and block, then the export
      const pm = await api.pdfMarks(spec.path);
      const notePath = pm.note ?? (await api.companion({ path: spec.path, title: null, properties: {}, block: null, find: false })).path;
      if (!notePath || !/\.md$/i.test(notePath) || notePath.startsWith("../") || notePath.startsWith("/") || /^[A-Za-z]:/.test(notePath)) {
        throw new Error(`Unsafe companion note path: ${notePath}`);
      }
      const active = pm.marks.filter((m) => m.kind !== "deleted").sort((a, b) => a.page - b.page);
      const replies = new Map<string, string[]>();
      for (const m of active) {
        if (m.kind === "postit" && m.on) {
          const txt = m.text.trim();
          if (txt) replies.set(m.on, [...(replies.get(m.on) ?? []), txt]);
        }
      }
      const lines: string[] = [];
      for (const m of active) {
        if (m.kind === "highlight" || m.kind === "underline" || m.kind === "strike") {
          const exact = m.quote?.exact?.replace(/\s+/g, " ").trim();
          lines.push(`- ${placeLink(spec.path, { page: m.page, annotation: m.id, quote: m.quote?.exact })}${exact ? ` — > ${exact}` : ""}`);
          for (const reply of replies.get(m.id) ?? []) lines.push(`  - ${reply}`);
        } else if ((m.kind === "postit" && !m.on) || m.kind === "text-box") {
          lines.push(`- ${placeLink(spec.path, { page: m.page, annotation: m.id })} — note: ${m.text.trim() || "(empty)"}`);
        } else if (m.kind === "clip") {
          lines.push(`- ${placeLink(spec.path, { page: m.page, annotation: m.id })} — figure clip${m.title ? `: ${m.title}` : ""}`);
        } else if (m.kind === "bookmark") {
          lines.push(`- ${placeLink(spec.path, { page: m.page, annotation: m.id })} — bookmark${m.title ? `: ${m.title}` : ""}`);
        }
      }
      for (let attempt = 0; attempt < 2; attempt++) {
        const doc = await api.file(notePath);
        const updated = buildAnnotationsMarkdown(doc.text, shownName(spec.path), lines);
        try {
          await api.putFile(notePath, updated, doc.mtime);
          break;
        } catch (err) {
          if (attempt === 0 && err instanceof ApiError && err.status === 409) continue;
          throw err;
        }
      }
      flash(`${lines.length} annotation(s) → ${shownName(notePath)}`);
    } catch (e) {
      flash(`Export failed: ${errText(e)}`, 6000);
    }
  }

  const zoom = (f: number) => r?.zoomBy(f);
  // the label: fit the width, again: the whole page
  const fitWidth = () => r?.setZoom(r.zoom === "page-width" ? "page-fit" : "page-width");
  // the box shows the page reached: clamped, or the same page when nothing changed (no "page" event then)
  const goto = (n: number) => { r?.goto(Math.max(1, Math.min(n, pages))); pageInput = String(r?.page ?? current); };
  const gotoTyped = () => { const n = Number(pageInput); if (Number.isFinite(n) && n >= 1) goto(n); else pageInput = String(current); };
  /** A link's words selected, or its annotation flashed: a PDF annotation's id, or one of the note's marks (`m-…`). */
  function mark(page: number, at: { quote?: string; annotation?: string }) {
    if (at.quote) void r?.selectWords(page, at.quote);
    if (at.annotation && MARK_ID.test(at.annotation)) void marks?.flash(at.annotation).then((ok) => { if (!ok) flash("That mark is gone"); });
    else if (at.annotation) void r?.flashAnnotation(page, at.annotation);
  }
  const runFind = (again = false, back = false) => r?.find(findQ, { again, back });
  /** The bar closed with its matches; the keys go back to this pane (its input, which had them, is gone). */
  function closeFind() { findOpen = false; findQ = ""; runFind(); lastUsed = paneEl; }
  const jump = (o: OutlineItem) => { if (o.page !== null) r?.goto(o.page + 1, o.y); };

  async function undo() {
    if (await tools?.undo()) flash("Mark taken back"); else flash("Nothing to take back");
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && readerMenu?.open) {
      e.preventDefault();
      e.stopPropagation();
      closeReaderMenu(true);
      return;
    }
    if (e.key === "Escape" && marginNote && readerWidth >= 860) {
      e.preventDefault();
      e.stopPropagation();
      closeMargin();
      return;
    }
    const mod = e.ctrlKey || superOf(e);
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); e.stopPropagation(); flash("Marks are saved as you make them"); return; }
    if (mod && e.key.toLowerCase() === "f") { e.preventDefault(); e.stopPropagation(); findOpen = true; flushSync(); findInput?.select(); return; } // focused at once: the next keys are the query's, not the pane's
    // zoom the page, not the app (the shell's Ctrl+= scales the whole UI)
    if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); e.stopPropagation(); zoom(1.15); return; }
    if (mod && e.key === "-") { e.preventDefault(); e.stopPropagation(); zoom(1 / 1.15); return; }
    if (mod && e.key === "0") { e.preventDefault(); e.stopPropagation(); fitWidth(); return; }
    const t = e.target as HTMLElement;
    const typing = t.isContentEditable || /^(INPUT|TEXTAREA)$/.test(t.tagName);
    if (mod && !e.shiftKey && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); e.stopPropagation(); void undo(); return; }
    if (mod || typing) return;
    if (picked && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); e.stopPropagation(); deletePicked(); return; }
    if (picked && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); unpick(); return; }
    // zoomed to a column and at its end: Space / PageDown / ↓ go on to the next column, as reading does
    if ((e.key === " " || e.key === "PageDown" || e.key === "ArrowDown") && !e.shiftKey && r?.atColumnEnd()) {
      e.preventDefault(); e.stopPropagation();
      void r.nextColumn();
      return;
    }
    // ← / → turn the page (the page before / after the one in view), as a book reader does
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.altKey && !e.shiftKey) {
      e.preventDefault(); e.stopPropagation();
      goto(current + (e.key === "ArrowRight" ? 1 : -1));
      return;
    }
    const k = e.key.toLowerCase();
    if (k === "escape" && findOpen && tool === "select" && !erasing) { e.preventDefault(); closeFind(); return; }
    // a text mark's key marks the selection at once, else picks that tool
    const textMark = ({ h: "highlight", u: "underline", x: "strike" } as const)[k as "h" | "u" | "x"];
    if (textMark) { void tools?.markSelection(textMark).then((done) => { if (!done) pick(textMark); }); }
    else if (k === "p") pick("ink");
    else if (k === "t") pick("text");
    else if (k === "n") pick("postit");
    else if (k === "c") pick("clip");
    else if (k === "m") pick("stamp");
    else if (k === "b") void toggleBookmark();
    else if (k === "e") erase();
    else if (k === "v" || (k === "escape" && (tool !== "select" || erasing))) pick("select");
    else if (k === "d") toggleDark();
    else return;
    e.preventDefault();
  }

  // A double-click on the page's white (between lines, a margin, the gutter) zooms to the text column there, the
  // phone's double tap (core pdf_columns.rs); on a word it still selects the word. Again: the zoom before.
  function columnZoom(e: MouseEvent) {
    if (!r || tool !== "select" || erasing || (e.target as HTMLElement).closest(".textLayer span, a, .linkLayer section, [data-annotation-id]")) return;
    e.preventDefault();
    void r.zoomToColumn(e.clientX, e.clientY).then((ok) => { if (!ok) flash("No text column there", 2000); });
  }

  // Ctrl+wheel and a touchpad pinch zoom the pages smoothly: scaled at once, drawn sharp when the gesture rests
  // (lib/pdf-reader.ts) — the app's own Ctrl+wheel (pane-zoom.ts) leaves a PDF alone
  function pinch(e: WheelEvent) {
    if (!e.ctrlKey || !r) return;
    e.preventDefault();
    const px = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    r.zoomBy(Math.exp(-px / 300), { x: e.clientX, y: e.clientY });
  }

  // Keys typed with nothing focused go to the PDF pane used last (a press on a page normally focuses its scroll box).
  let paneEl: HTMLDivElement;
  /** The keys to the pages (PageDown, Ctrl+=) when nobody holds them: nothing focused, or only the dock around this pane. */
  const takeFreeKeys = () => {
    const a = document.activeElement;
    if (!a || a === document.body || (a !== paneEl && a.contains(paneEl))) { lastUsed = paneEl; container?.focus({ preventScroll: true }); }
  };
  const markUsed = (e: PointerEvent) => {
    lastUsed = paneEl;
    if (readerMenu?.open && !readerMenu.contains(e.target as Node)) closeReaderMenu();
    // a press on the pages gives them the keys (PageDown scrolls them, Ctrl+= zooms them, not the tab's text), also
    // when a tool's press prevents the default focus move
    if (container.contains(e.target as Node) && !container.contains(document.activeElement)) container.focus({ preventScroll: true });
  };
  $effect(() => {
    // keys with nothing focused, or the dock's wrapper around this pane (a click on the page focuses it): this pane's
    const onWin = (e: KeyboardEvent) => {
      const a = document.activeElement;
      if ((a === document.body || (a !== paneEl && a?.contains(paneEl))) && lastUsed === paneEl && paneEl.isConnected) onkeydown(e);
    };
    window.addEventListener("keydown", onWin);
    // the module keeps the last pane used: a closed one must not stay alive through it
    return () => { window.removeEventListener("keydown", onWin); if (lastUsed === paneEl) lastUsed = null; };
  });

  const labelOf = (z: Zoom, s: number) => (z === "page-width" ? "Fit" : z === "page-fit" ? "Page" : `${Math.round(s * 100)}%`);
  let disposed = false;
  async function openViewer(): Promise<void> {
    try {
      const was = savedPosition();
      // read further on another device (its note's place newer than this viewer's): opened there
      const noted = currentPaneSpec(panel.id, spec).page ? null : await noteOfPdf().then((n) => (n ? notedPlace(n) : null));
      if (noted && noted.page !== was.page && noted.at > (pdfPosition(spec.path).t ?? 0)) { was.page = noted.page; was.y = null; }
      if (noted) notedPage = noted.page;
      const readerEngine = await engine(engineName);
      if (disposed) return;
      const { page } = currentPaneSpec(panel.id, spec);
      const reader = await openReader(container, spec.path, readerEngine, { zoom: was.zoom ?? openZoom(), page: page ?? was.page, y: page ? null : was.y });
      if (disposed) { reader.destroy(); return; }
      r = reader;
      pages = reader.pages;
      outline = reader.outline;
      current = reader.page; pageInput = String(current);
      scaleLabel = labelOf(reader.zoom, reader.scale);
      marks = attachPdfMarks(reader, spec.path, marksChanged);
      tools = attachTools(container, reader, marks, { saved, failed: (e) => flash(`Not saved: ${errText(e)}`, 6000), selected: (m) => { picked = m; placeBar(); } });
      pick(tool, false);
      if (panel.isActive) takeFreeKeys();
      reader.on("page", (n) => { pageInput = String(n); current = n; rememberPosition(); seeBookmark(); });
      reader.on("scale", ({ scale, zoom: z }) => { scaleLabel = labelOf(z, scale); rememberPosition(); });
      reader.on("find", ({ current: c, total, done }) => { findInfo = total ? `${c}/${total}` : done ? "No match" : "…"; });
      // A new request may have arrived while the reader was loading. Each destination is used once.
      const target = currentPaneSpec(panel.id, spec);
      if (target.page !== undefined) {
        if (target.page !== page) goto(target.page);
        mark(target.page, target);
        panel.updateParameters({ page: undefined, quote: undefined, annotation: undefined });
      }
      pdfPages.set(panel.id, (n, at) => { goto(n); if (at) mark(n, at); });
    } catch (err) {
      error = errText(err);
    }
  }

  /** After a failure: this file once more, by the other engine. */
  function openWithOther(): void {
    engineName = otherEngine(engineName);
    error = "";
    void openViewer();
  }

  let selTimer = 0;
  function placeSelPill() {
    const domSel = document.getSelection();
    if (!domSel || domSel.isCollapsed || !domSel.rangeCount || !wrap || !container?.contains(domSel.anchorNode)) { selAt = null; return; }
    const b = domSel.getRangeAt(0).getBoundingClientRect(), w = wrap.getBoundingClientRect();
    if (!b.width && !b.height) { selAt = null; return; }
    const below = b.bottom - w.top + 8, above = b.top - w.top - 40;
    selAt = { left: Math.max(145, Math.min(w.width - 145, b.left + b.width / 2 - w.left)), top: below + 38 > w.height && above > 0 ? above : below };
  }
  async function syncSelection() {
    const domSel = document.getSelection();
    if (!r || !domSel || domSel.isCollapsed || !container?.contains(domSel.anchorNode)) { selPassage = ""; selAt = null; return; }
    const parts = await r.selection(), text = parts.map((s) => s.text).join("\n").trim() || domSel.toString().trim();
    if (!text) { selPassage = ""; selAt = null; return; }
    selPassage = text; selPage = parts[0]?.page ?? current ?? 1; placeSelPill();
  }

  onMount(() => {
    const offMove = beforeReaderMove(spec.path, () => {
      moved = true;
      clearTimeout(posTimer);
      if (posTimer) writePosition();
    });
    void openViewer();
    const offActive = panel.onDidActiveChange((e) => { if (e.isActive && r) requestAnimationFrame(takeFreeKeys); });
    const onSelChange = () => { clearTimeout(selTimer); selTimer = window.setTimeout(() => void syncSelection(), 60); };
    document.addEventListener("selectionchange", onSelChange);
    // Fit the whole page again if the toolbar changes the available height. A tab returning at the same size only
    // needs to redraw the pages that were hidden.
    let fittedWidth = 0, fittedHeight = 0;
    const offPan = attachPan(container, () => tool === "select" && !erasing);
    let hidden = false;
    const ro = new ResizeObserver(() => {
      const w = container.clientWidth;
      if (!w) { hidden = true; return; }
      const h = container.clientHeight;
      const refit = w !== fittedWidth || (r?.zoom === "page-fit" && h !== fittedHeight);
      fittedWidth = w;
      fittedHeight = h;
      // back from a background tab at the same width: its pages drawn again (they could come back white)
      if (hidden && !refit) r?.shown();
      hidden = false;
      if (refit) r?.refit();
    });
    ro.observe(container);
    return () => {
      offMove();
      disposed = true;
      document.removeEventListener("selectionchange", onSelChange);
      marks?.stop(); offPan(); offActive.dispose(); pdfPages.delete(panel.id); ro.disconnect(); clearTimeout(posTimer); clearTimeout(exportTimer); clearTimeout(selTimer);
      if (posTimer) writePosition(); // a quick close after turning still keeps the latest page
      if (noteTimer) flushPlace(); // closed while a page was being held: its place still goes to the note
      // closed within the export's wait: the note still follows the last marks, once they are saved
      const reader = r;
      void (tools?.destroy() ?? Promise.resolve()).finally(() => { reader?.destroy(); if (exportTimer !== 0) { exportTimer = 0; void toNotes(); } });
      releaseCanvases(container);
    };
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pdf-pane" {onkeydown} onpointerdown={markUsed} bind:this={paneEl} bind:clientWidth={readerWidth}>
  <div class="reader-controls">
    <header class="reader-head">
      <div class="title" title={spec.path}>
        <h1 class="name phone-duplicate">{shownName(spec.path)}</h1>
        {#if arxivId}<span class="arxiv-tag" title="Detected arXiv paper ID">arXiv:{arxivId}</span>{/if}
        {#if engineName !== "pdfium"}<span class="engine" title="Read by {ENGINE_LABEL[engineName]} (Settings → PDF → engine)">{ENGINE_LABEL[engineName]}</span>{/if}
      </div>
      <div class="document-actions" role="group" aria-label="Document actions">
        <button class="note-action" title="Open this paper's companion note" aria-label="Paper's note" onclick={() => void notesBeside(spec.path)}><Icon name="file-text" size={15} /><span class="note-label">Paper's note</span></button>
        <button class="icon-btn" title="Copy a link to this page or the selected text" aria-label="Copy link" onclick={copyLink}><Icon name="link" size={15} /></button>
        <button class="icon-btn" title="Export with marks (Shift+click to flatten for printing)" aria-label="Export with marks" onclick={(e) => void exportWithMarks(spec.path, e.shiftKey ? "flat" : "annotations")}><Icon name="download" size={15} /></button>
        <details class="reader-menu" bind:this={readerMenu}>
          <summary class="icon-btn" title="More PDF actions" aria-label="More PDF actions"><Icon name="more" size={16} /></summary>
          <div class="menu-items">
            <button aria-pressed={spread} onclick={() => { toggleSpread(); closeReaderMenu(true); }}><Icon name="library" size={15} />Two pages</button>
            <button aria-pressed={dark} onclick={() => { toggleDark(); closeReaderMenu(true); }}><Icon name="moon" size={15} />Dark pages</button>
            <hr />
            <button disabled={openingMargin} onclick={() => { closeReaderMenu(true); void readCompanion(); }}>
              <Icon name="panel-right" size={15} />{marginNote ? "Close reading margin" : "Read companion note in margin"}
            </button>
            <button onclick={() => { void toNotes(); closeReaderMenu(true); }}><Icon name="quote" size={15} />Highlights into the note</button>
            <button onclick={() => { void exportWithMarks(spec.path, "flat"); closeReaderMenu(true); }}><Icon name="download" size={15} />Export flattened PDF</button>
          </div>
        </details>
      </div>
    </header>
    <div class="toolbar">
      <div class="navigation" role="group" aria-label="Document navigation">
        <button class="icon-btn" class:on={outlineOpen && side === "outline"} aria-pressed={outlineOpen && side === "outline"} title="Outline" aria-label="Outline" onclick={() => toggleSide("outline")} disabled={!outline.length}>
          <Icon name="contents" size={15} />
        </button>
        <button class="icon-btn" class:on={outlineOpen && side === "pages"} aria-pressed={outlineOpen && side === "pages"} title="Pages" aria-label="Pages" onclick={() => toggleSide("pages")} disabled={!pages}>
          <Icon name="pages" size={15} />
        </button>
        <button class="icon-btn" class:on={outlineOpen && side === "marks"} aria-pressed={outlineOpen && side === "marks"} title="Marks: every highlight, post-it, clip and bookmark, kept in the PDF's note" aria-label="Marks" onclick={() => toggleSide("marks")} disabled={!pages}>
          <Icon name="notes" size={15} />{#if markList.length}<span class="count">{markList.length}</span>{/if}
        </button>
        <button class="icon-btn" class:on={findOpen} aria-pressed={findOpen} aria-label="Find" title="Find (Ctrl+F)" onclick={() => { if (findOpen) closeFind(); else { findOpen = true; requestAnimationFrame(() => findInput?.focus()); } }}><Icon name="search" size={14} /></button>
      </div>
      <div class="page-tools" role="group" aria-label="Page navigation">
        {#if pages}
          <span class="pager">
            <input class="page-in" bind:value={pageInput} onkeydown={(e) => { if (e.key === "Enter") gotoTyped(); }} onblur={() => (pageInput = String(current))} inputmode="numeric" aria-label="Page" />
            <span class="faint">/ {pages}</span>
          </span>
          <button class="icon-btn" title="Zoom out" onclick={() => zoom(1 / 1.15)}><Icon name="minus" size={14} /></button>
          <button class="zoom-label" title="Fit the width; again: the whole page" onclick={fitWidth}>{scaleLabel}</button>
          <button class="icon-btn" title="Zoom in" onclick={() => zoom(1.15)}><Icon name="plus" size={14} /></button>
        {/if}
        <button class="icon-btn" title="Rotate the pages" aria-label="Rotate" onclick={rotate}><Icon name="repeat" size={14} /></button>
        <button class="annotate-toggle" aria-label="Annotate" class:on={annotateOpen || tool !== "select" || erasing} aria-expanded={annotateOpen} onclick={() => (annotateOpen = !annotateOpen)}><Icon name="pen" size={15} /><span>Annotate</span></button>
      </div>
      <div class="annotation" class:expanded={annotateOpen}>
        <div class="tools" role="toolbar" aria-label="Annotation tools">
          <button class="tool" class:on={tool === "select" && !erasing} aria-pressed={tool === "select" && !erasing} aria-label="Select" aria-keyshortcuts="V" title="Select (V)" onclick={() => pick("select")}>
            <Icon name="pointer" size={15} />
          </button>
          <button class="tool" class:on={tool === "highlight"} aria-pressed={tool === "highlight" && !erasing} aria-label="Highlight" aria-keyshortcuts="H" title="Highlight (H): select text to mark it; H over a selection marks it at once" onclick={() => pick("highlight")}>
            <Icon name="highlighter" size={15} />
          </button>
          <button class="tool" class:on={tool === "underline"} aria-pressed={tool === "underline" && !erasing} title="Underline (U): select text to underline it" aria-label="Underline" aria-keyshortcuts="U" onclick={() => pick("underline")}>
            <Icon name="underline" size={15} />
          </button>
          <button class="tool" class:on={tool === "strike"} aria-pressed={tool === "strike" && !erasing} title="Strike through (X): select text to strike it" aria-label="Strike through" aria-keyshortcuts="X" onclick={() => pick("strike")}>
            <Icon name="strike" size={15} />
          </button>
          <button class="tool" class:on={tool === "ink"} aria-pressed={tool === "ink" && !erasing} aria-label="Pen / stylus" aria-keyshortcuts="P" title="Pen / stylus (P)" onclick={() => pick("ink")}>
            <Icon name="pen" size={15} />
          </button>
          <button class="tool" class:on={tool === "text"} aria-pressed={tool === "text" && !erasing} aria-label="Text note" aria-keyshortcuts="T" title="Text note (T)" onclick={() => pick("text")}>
            <Icon name="text" size={15} />
          </button>
          <button class="tool" class:on={tool === "postit"} aria-pressed={tool === "postit" && !erasing} title="Post-it (N): click a place; over a highlight it is that passage's" aria-label="Post-it" aria-keyshortcuts="N" onclick={() => pick("postit")}>
            <Icon name="sticky" size={15} />
          </button>
          <button class="tool" class:on={tool === "clip"} aria-pressed={tool === "clip" && !erasing} title="Clip an area (C): drag a box around a figure or an equation" aria-label="Clip an area" aria-keyshortcuts="C" onclick={() => pick("clip")}>
            <Icon name="crop" size={15} />
          </button>
          <button class="tool" class:on={tool === "stamp"} aria-pressed={tool === "stamp" && !erasing} title="Stamp (M): ✓ ? ! ★ where you click" aria-label="Stamp" aria-keyshortcuts="M" onclick={() => pick("stamp")}>
            <Icon name="stamp" size={15} />
          </button>
          <button class="tool fill" class:on={bookmarked} title="Bookmark this page (B)" aria-label="Bookmark this page" aria-keyshortcuts="B" aria-pressed={bookmarked} onclick={() => void toggleBookmark()}>
            <Icon name="bookmark" size={15} />
          </button>
          <button class="tool" class:on={erasing} title="Eraser (E): a saved mark taken out where you click" aria-label="Eraser" aria-keyshortcuts="E" aria-pressed={erasing} onclick={() => erase()}>
            <Icon name="eraser" size={15} />
          </button>
        </div>
        {#if tool !== "select"}
          <div class="tool-options" role="group" aria-label="Annotation settings">
            {#each Object.entries(COLORS) as [name, hex] (name)}
              <button class="swatch" class:on={color === hex} aria-pressed={color === hex} style:background={hex} title={name} aria-label={name} onclick={() => pickColor(hex)}></button>
            {/each}
            {#if tool === "stamp"}
              {#each Object.entries(STAMPS) as [name, glyph] (name)}
                <button class="tool stamp" class:on={stamp === name} aria-pressed={stamp === name} title={name} aria-label={`Stamp ${name}`} onclick={() => pickStamp(name as Stamp)}>{glyph}</button>
              {/each}
            {/if}
            {#if tool === "ink"}
              <input class="thick" type="range" min="1" max="12" bind:value={thickness} oninput={() => tools?.setThickness(thickness)} aria-label="Thickness" title="Thickness" />
            {/if}
          </div>
        {/if}
      </div>
    </div>
  </div>
  {#if pages}
    <div class="reading-progress" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={pages}
      aria-valuenow={current} aria-valuetext={`Page ${current} of ${pages}`} title={`Page ${current} of ${pages}`}>
      <span style:width={`${100 * current / pages}%`}></span>
    </div>
  {/if}

  {#if findOpen}
    <div class="findbar">
      <input bind:this={findInput} bind:value={findQ} placeholder="Find in document" aria-label="Find in document" oninput={() => runFind()} onkeydown={(e) => { if (e.key === "Enter") runFind(true, e.shiftKey); if (e.key === "Escape") closeFind(); }} />
      <span class="faint small">{findQ ? findInfo : ""}</span>
      <button class="icon-btn" title="Previous (Shift+Enter)" onclick={() => runFind(true, true)}>↑</button>
      <button class="icon-btn" title="Next (Enter)" onclick={() => runFind(true)}>↓</button>
    </div>
  {/if}

  <div class="body">
    {#if outlineOpen}
      <div class="side-panel">
        <h2>{side === "outline" ? "Outline" : side === "pages" ? "Pages" : "Marks"}</h2>
        {#if side === "outline" && outline.length}
          <nav class="outline scroll" aria-label="Outline">
            {#each outline as o, i (i)}
              <button class="ol-item" style:padding-left="{10 + o.depth * 12}px" onclick={() => jump(o)}>{o.title}</button>
            {/each}
          </nav>
        {:else if side === "pages" && pages}
          <PdfThumbs {pages} path={spec.path} engine={engineName} {current} {dark} {rotation} sizeOf={(n) => r?.pageSize(n) ?? [612, 792]} onpick={goto} />
        {:else if side === "marks"}
          <PdfMarksList marks={markList} {current} onpick={pickFromList} />
        {/if}
      </div>
    {/if}
    <div class="viewer-wrap" bind:this={wrap}>
      {#if picked && barAt}
        <PdfMarkBar mark={picked} at={barAt} path={spec.path} onrecolor={(hex) => editPicked(recoloured(picked!, hex))} onreword={(t) => editPicked(reworded(picked!, t))} ondelete={deletePicked} onclose={unpick} />
      {:else if selPassage && selAt}
        <div class="sel-pill" style:left="{selAt.left}px" style:top="{selAt.top}px" role="toolbar" aria-label="Selected PDF passage" data-testid="pdf-selection-bar">
          {#if arxivId}<span class="arxiv-tag">arXiv:{arxivId}</span>{/if}
          <button onmousedown={(e) => e.preventDefault()} onclick={() => {
            const link = placeLink(spec.path, { page: selPage, quote: selPassage });
            const result = insertIntoActiveNote("> " + selPassage.replaceAll("\n", "\n> ") + "\n\n" + link);
            if (!result.ok) toast("Open a note beside the PDF", result.reason);
          }}>Quote in note</button>
          <button onmousedown={(e) => e.preventDefault()} onclick={() => void copyPlace({ page: selPage, quote: selPassage })}>Copy link</button>
        </div>
      {/if}
      <div class="viewer-container" tabindex="-1" onscroll={() => { rememberPosition(); if (picked) placeBar(); else if (selPassage) placeSelPill(); }} class:inking={tool === "ink"} class:noting={tool === "text" || tool === "postit" || tool === "clip" || tool === "stamp"} class:can-pan={tool === "select" && !erasing} class:erasing class:dark bind:this={container} onwheel={pinch} onclickcapture={eraseClick} oncontextmenu={pageMenu} ondblclick={columnZoom}>
        <div class="pdfViewer"></div>
      </div>
      {#if error}
        <div class="pane-empty overlay">
          <p class="muted">{ENGINE_LABEL[engineName]} could not open this PDF.</p><p class="faint small">{error}</p>
          <button class="btn" onclick={openWithOther}>Open with {ENGINE_LABEL[otherEngine(engineName)]}</button>
        </div>
      {/if}
    </div>
    {#if marginNote}
      <LinkedNoteMargin title={shownName(marginNote)} card={marginCard} failed={marginFailed} sheet={readerWidth < 860} onclose={closeMargin}
        onopen={() => { closeMargin(); void notesBeside(spec.path); }} />
    {/if}
  </div>
  {#if status}<div class="status" role="status">{status}</div>{/if}
</div>

<style>
  .pdf-pane {
    --reader-green: var(--journal-green, var(--accent));
    --reader-wash: var(--journal-wash, var(--accent-soft, var(--bg-hover)));
    --reader-ink: var(--journal-ink, var(--heading));
    --reader-serif: var(--journal-serif, Georgia, serif);
    --reader-button: calc(28px * var(--ui-scale, 1));
    display: flex; flex-direction: column; min-width: 0; height: 100%; position: relative; container: reader / inline-size;
    background: var(--bg); outline: none; font-size: calc(12.5px * var(--ui-scale, 1));
  }
  .reader-controls { display: contents; }
  .reader-head, .toolbar, .navigation, .page-tools, .document-actions, .title, .annotation, .tools, .tool-options {
    display: flex; align-items: center;
  }
  .reader-head {
    justify-content: space-between; gap: 4px 10px; padding: 4px clamp(8px, 2%, 18px) 2px;
    position: relative; z-index: 31; flex: none;
  }
  .title { flex: 1 1 0; min-width: 0; gap: 4px 8px; flex-wrap: wrap; }
  .name {
    flex: 0 1 auto; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    color: var(--reader-ink); margin: 0; padding: 0; border: 0;
    font: 500 calc(19px * var(--ui-scale, 1))/1.18 var(--reader-serif); letter-spacing: -.02em;
  }
  .engine { color: var(--text-muted); font-size: .83em; }
  .document-actions { flex: none; gap: 2px; }
  .note-action, .annotate-toggle {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: var(--reader-button); padding: 0 8px;
    border-radius: var(--radius-lg); color: var(--reader-green); background: var(--reader-wash); white-space: nowrap;
    font-weight: 550;
  }
  .note-action:hover, .annotate-toggle:hover { box-shadow: inset 0 0 0 1px var(--reader-green); }
  .annotate-toggle:not(.on) { background: transparent; color: var(--text-muted); }
  .reader-menu { position: relative; }
  .reader-menu summary { list-style: none; cursor: pointer; }
  .reader-menu summary::-webkit-details-marker { display: none; }
  .reader-menu[open] summary { background: var(--reader-wash); color: var(--reader-green); }
  .menu-items {
    position: absolute; inset: calc(100% + 4px) 0 auto auto; width: max-content; max-width: min(250px, 85cqw);
    display: grid; gap: 2px; padding: 5px; background: var(--bg-elev); border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg); box-shadow: var(--shadow-pop);
  }
  .menu-items button { display: flex; gap: 8px; align-items: center; text-align: left; padding: 7px 10px; border-radius: var(--radius-sm); }
  .menu-items button:hover { background: var(--bg-hover); }
  .menu-items button[aria-pressed="true"] { color: var(--reader-green); background: var(--reader-wash); }
  .menu-items hr { margin: 3px 4px; background: var(--border); height: 1px; border: 0; }
  .toolbar {
    gap: 3px 8px; flex-wrap: wrap; padding: 2px clamp(8px, 2%, 18px) 4px;
    border-bottom: 1px solid var(--border); color: var(--text-muted); flex: none;
  }
  .navigation, .page-tools, .annotation, .tools, .tool-options { gap: 2px; flex-wrap: wrap; }
  .page-tools { margin-right: auto; }
  .annotation { gap: 4px 6px; min-width: 0; }
  .annotate-toggle { display: none; }
  .tool, .pdf-pane .icon-btn {
    display: inline-grid; place-items: center; min-width: var(--reader-button); width: auto; min-height: var(--reader-button);
    height: auto; padding: 0 5px; border-radius: var(--radius-sm); color: var(--text-muted);
  }
  .tool:enabled:hover, .pdf-pane .icon-btn:not(:disabled):hover { background: var(--bg-hover); color: var(--text); }
  .pdf-pane .icon-btn:disabled { opacity: .4; }
  .tool.on, .pdf-pane .icon-btn.on { background: var(--reader-wash); color: var(--reader-green); }
  .tool.fill.on :global(path) { fill: currentColor; }
  .tool.stamp { font-size: 1em; font-weight: 700; }
  .tool-options { gap: 3px; margin-left: 2px; padding-left: 6px; border-left: 1px solid var(--border); }
  .swatch { width: calc(16px * var(--ui-scale, 1)); aspect-ratio: 1; border-radius: 50%; border: 2px solid transparent; margin: 0 1px; }
  .swatch.on { border-color: var(--text); }
  .thick { width: 70px; margin-left: 4px; accent-color: var(--reader-green); }
  .pager { display: inline-flex; align-items: center; gap: 4px; margin-inline: 5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .page-in { width: 3.2em; text-align: center; background: var(--bg); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); color: var(--text); font: inherit; padding: 3px 0; }
  .zoom-label { min-width: 3.3em; padding: 4px; border-radius: var(--radius-sm); color: var(--text); font-variant-numeric: tabular-nums; }
  .zoom-label:hover { background: var(--bg-hover); }
  .icon-btn .count { font-size: .8em; line-height: 1; color: var(--text-muted); }
  .reading-progress { height: 2px; flex: none; background: var(--border); }
  .reading-progress span { display: block; height: 100%; background: var(--reader-green); }
  .findbar { display: flex; align-items: center; gap: 6px; padding: 5px max(8px, 2%); border-bottom: 1px solid var(--border); background: var(--reader-wash); flex: none; }
  .findbar input { flex: 0 1 280px; min-width: 0; background: var(--bg); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); color: var(--text); font: inherit; padding: 5px 8px; }
  .body { flex: 1; min-height: 0; display: flex; position: relative; }
  .side-panel { display: flex; flex-direction: column; flex: none; width: clamp(165px, 34%, 260px); background: var(--bg); border-right: 1px solid var(--border); }
  .side-panel h2 { margin: 0; padding: 12px 12px 6px; color: var(--reader-ink); font: 500 calc(21px * var(--ui-scale, 1))/1.2 var(--reader-serif); letter-spacing: -.02em; }
  .outline { min-height: 0; overflow: auto; padding: 2px 6px 6px; }
  .ol-item { display: block; width: 100%; text-align: left; padding: 6px 10px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-radius: var(--radius-sm); }
  .ol-item:hover { background: var(--reader-wash); color: var(--reader-green); }
  .viewer-wrap { position: relative; flex: 1; min-width: 0; }
  /* the reader scrolls this box (lib/pdf-reader.ts) */
  .viewer-container { position: absolute; inset: 0; overflow: auto; background: var(--pdf-bg); outline: none; }
  .viewer-container :global(.kandinsky-note-input[aria-invalid="true"]) { outline: 2px solid var(--red); }
  .overlay button { margin-top: 8px; padding: 4px 12px; border: 1px solid var(--border-strong); border-radius: 6px; pointer-events: auto; }
  .overlay button:hover { background: var(--bg-hover); }
  @container reader (max-width: 700px) {
    .annotate-toggle { display: inline-flex; }
    .annotation { display: none; flex: 1 0 100%; }
    .annotation.expanded { display: flex; }
  }
  @container reader (max-width: 510px) {
    .note-label { display: none; }
    .side-panel { position: absolute; inset: 0 auto 0 0; width: min(260px, 78%); z-index: 23; box-shadow: var(--shadow-pop); }
  }
  :global(html.phone) .pdf-pane { --reader-button: 40px; }
  /* Two rows keep the page, zoom and annotation controls together, including at 320px. */
  :global(html.phone) .reader-controls {
    display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center;
    padding: 3px 8px; border-bottom: 1px solid var(--border); position: relative; z-index: 31;
    color: var(--text-muted); flex: none;
  }
  :global(html.phone) .reader-head, :global(html.phone) .toolbar { display: contents; }
  :global(html.phone) .title { grid-row: 1; grid-column: 1 / -1; }
  :global(html.phone) .navigation { grid-row: 2; grid-column: 1; }
  :global(html.phone) .document-actions { grid-row: 2; grid-column: 2; }
  :global(html.phone) .page-tools, :global(html.phone) .annotation { grid-column: 1 / -1; }
  :global(html.phone) .page-tools { margin: 0; justify-content: space-between; }
  :global(html.phone) .note-label { display: none; }
  :global(html.phone) .note-action { min-width: var(--reader-button); }
  @container reader (max-width: 370px) {
    :global(html.phone) .reader-controls { --reader-button: 36px; padding-inline: 5px; }
    /* Override the shell's fixed 40px width while retaining its full-height targets. */
    :global(html.phone) .reader-controls .icon-btn { width: var(--reader-button) !important; }
    :global(html.phone) .page-in { width: 2.5em; }
    :global(html.phone) .annotate-toggle { min-width: 40px; }
    :global(html.phone) .annotate-toggle span { display: none; }
  }
  :global(html.phone) .annotate-toggle { display: inline-flex; order: 1; }
  :global(html.phone) .annotation { display: none; order: 2; flex: 1 0 100%; }
  :global(html.phone) .annotation.expanded { display: flex; }
  :global(html.phone) .annotation.expanded .tools { row-gap: 0; }
  :global(html.phone) .tool-options { min-height: 34px; }
  :global(html.phone) .swatch { width: 25px; }
  :global(html.phone) .pager { margin-inline: 2px; }
  :global(html.phone) .page-in, :global(html.phone) .findbar input { font-size: 16px; }
  :global(html.phone) .menu-items button { min-height: 40px; }
  .viewer-container.inking { touch-action: none; } /* stylus strokes are not scroll gestures */
  /* the pen and the text note take a press on text or a link too (lib/pdf-tools.ts) */
  .viewer-container.inking :global(.pageLayers > div), .viewer-container.noting :global(.pageLayers > div),
  .viewer-container.inking :global(.linkLayer > a), .viewer-container.noting :global(.linkLayer > a) { pointer-events: none; }
  .viewer-container.inking :global(.page), .viewer-container.noting :global(.page) { cursor: crosshair; }
  /* the select tool: the page's blank parts drag it (lib/pdf-pan.ts), text keeps its text cursor */
  .viewer-container.can-pan :global(.pdfViewer .page), .viewer-container.can-pan :global(.textLayer) { cursor: grab; }
  .viewer-container.can-pan :global(.textLayer span) { cursor: text; }
  .viewer-container:global(.panning), .viewer-container:global(.panning) :global(*) { cursor: grabbing !important; user-select: none; }
  .viewer-container :global(.pdfViewer .page) { margin: 14px auto; border: none; box-shadow: 0 1px 3px #0002, 0 6px 20px #0002; border-radius: 2px; } /* literal: a sheet of paper */
  :global(html.eink) .viewer-container :global(.pdfViewer .page) { box-shadow: 0 0 0 1px var(--border); }
  /* dark reading: invert the rendered page (Zotero/Okular-style); annotation layers keep their colours */
  .viewer-container.dark :global(.pdfViewer .page .canvasWrapper) { filter: invert(.88) hue-rotate(180deg); }
  /* a link's annotation (#annotation=…), pointed at once it is drawn */
  .viewer-container :global(.kandinsky-flash-mark) { animation: kandinsky-flash-mark 1.6s ease-out 2; }
  @keyframes -global-kandinsky-flash-mark { 0%, 40% { filter: drop-shadow(0 0 3px var(--accent)) drop-shadow(0 0 8px var(--accent)); } 100% { filter: none; } }
  .viewer-container :global(.kandinsky-flash) { animation: kandinsky-flash 1.6s ease-out 2; border-radius: 2px; }
  @keyframes -global-kandinsky-flash { 0%, 40% { box-shadow: 0 0 0 3px var(--accent), 0 0 18px 4px var(--accent); } 100% { box-shadow: 0 0 0 3px transparent; } }
  .overlay { position: absolute; inset: 0; }
  .status { position: absolute; bottom: 14px; left: 50%; transform: translateX(-50%); background: var(--bg-elev); border: 1px solid var(--border); border-radius: 999px; padding: 5px 14px; font-size: calc(12.5px * var(--ui-scale, 1)); color: var(--text); box-shadow: var(--shadow-pop); pointer-events: none; }
  .viewer-container.erasing :global(.page) { cursor: crosshair; }
  .arxiv-tag { font-family: var(--font-mono); font-size: calc(10.5px * var(--ui-scale, 1)); padding: 1px 6px; border-radius: 999px; color: var(--reader-green); background: color-mix(in srgb, var(--reader-green) 13%, transparent); border: 1px solid color-mix(in srgb, var(--reader-green) 32%, transparent); flex: none; }
  .sel-pill { position: absolute; z-index: 22; transform: translateX(-50%); display: inline-flex; align-items: center; gap: 4px; padding: 4px 7px; border-radius: var(--radius-lg); background: var(--bg-elev); border: 1px solid var(--border-strong); box-shadow: var(--shadow-pop); font-size: calc(11.5px * var(--ui-scale, 1)); white-space: nowrap; }
  .sel-pill button { padding: 4px 7px; border-radius: var(--radius-sm); color: var(--reader-green); font-weight: 550; background: var(--reader-wash); cursor: pointer; }
  .sel-pill button:hover { box-shadow: inset 0 0 0 1px var(--reader-green); }
  @container reader (max-width: 510px) {
    .sel-pill { left: 50% !important; width: max-content; max-width: calc(100% - 16px); flex-wrap: wrap; }
  }
</style>
