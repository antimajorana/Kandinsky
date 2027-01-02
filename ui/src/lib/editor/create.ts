// Kandinsky's CodeMirror 6 editor: the base every file gets (vim, history, search, selection, keys, the change / focus /
// selection callbacks, where it was left), plus a note's (note-extensions.ts: the live preview…) or a code file's
// (code-extensions.ts: its language, its server…). Links clicked: link-clicks.ts. Wiring follows obsidian-web's
// editor.js; the textarea-adapter glue is deliberately not ported.
import { diff } from "../frontmatter-edit";
import { installImagePeek } from "../image-peek";
import { basename } from "../paths";
import { onVaultChange } from "../vault";
import type { Problems } from "../state.svelte";
import { SELECTION_TEXT_MAX } from "../context.svelte";
import { ansiColors } from "./ansi";
import { formatNote } from "./md-format"; // registers the note keys' formatter (registry.noteFormat)
import { settings, onSettings } from "../settings.svelte";
import { EditorState, Compartment, Prec, Transaction, Text, type Extension, type ChangeSet } from "@codemirror/state";
import { EditorView, keymap, dropCursor, rectangularSelection, highlightActiveLine, highlightSpecialChars } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, redo } from "@codemirror/commands";
import { isMac } from "../keys";
import { indentOnInput, LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { searchKeymap, highlightSelectionMatches, search } from "@codemirror/search";
import { findPanel } from "./find-panel";
import { acceptCompletion, clearSnippet, closeCompletion, completionStatus } from "@codemirror/autocomplete";
import { vim, getCM } from "@replit/codemirror-vim";
import { bodyStart, frontmatterClose, redecorate, showRawProperties } from "./live/live-preview.js";
import { onRendererArrived } from "../lazy-render";
import { onPropertySpec } from "../property-spec.svelte";
import { lspFor, lspKeys } from "./lsp";
import { definitionClicks } from "./definition";
import { mathPreview } from "./math-preview";
import { editorMenu } from "./menu";
import { guestLock } from "../guest.svelte";
import { pluginCompletions, pluginHooks } from "./plugin-hooks";
import { kandinskyTheme } from "./theme";
import { drawnSelection } from "./drawn-selection";
import { defineEx, yankToClipboard, exHooks, modeLabel, stashVisual, restoreVisual, desktopKeys, type VimModeLabel } from "./vim-glue";
import { defineWordMotions } from "./vim-words";
import { tabKey, untouchedTaskList } from "./tab-keys";
import { placeOf, keepPlace, topIn, type Place } from "./places";
import { beforeReaderMove } from "../file-progress";
import { placeHooks } from "../registry";
import { noteExtensions, mdOptions } from "./note-extensions";
import { codeExtensions, codeOptions, countProblems, openReplace } from "./code-extensions";
import { setDiagnosticsEffect } from "@codemirror/lint";
import { texCite } from "./completion-sources";
import { linkClicks } from "./link-clicks";
import { blameExtension } from "./blame";
import { PANE_ZOOM_EVENT } from "../pane-zoom";
import type { Blame } from "../gen/Blame";

export { codeTools } from "./code-extensions";
export { headingRepeats } from "./heading-title";

export type { VimModeLabel } from "./vim-glue";

export interface EditorOptions {
  parent: HTMLElement;
  doc: string;
  /** Initial pane bindings, installed before the first view update. */
  extraExtensions?: Extension;
  path: string;
  /** Only a selection from the same saved revision is safe to restore. */
  savedRevision?: (content: string) => string;
  vim: boolean;
  /** 1-based line to place the caret on; default = start of body (after frontmatter). */
  line?: number;
  caretEnd?: boolean;
  /** The text changed (read it from `view` when needed: building a big note's text on every key is not free).
   *  `typed`: by the user (an input, a paste, an undo, the properties panel…), not set by the program (a load, a reload
   *  from disk); `keys`: only characters typed or deleted, which may be read a moment later (anything else, a panel's
   *  edit, is read back by what made it at once). */
  /** `edit`: the text before, the changes, the text after (to carry derived data over an edit). */
  onChange?: (typed: boolean, keys: boolean, edit: { before: Text; changes: ChangeSet; after: Text }) => void;
  onVimMode?: (mode: VimModeLabel) => void;
  onSave?: () => void;
  onQuit?: () => void;
  onFocus?: () => void;
  /** Diagnostic counts changed (code files only). */
  onProblems?: (p: Problems) => void;
  /** Main selection moved: 1-based inclusive lines and the selected text (empty for a caret). */
  onSelection?: (s: { from_line: number; to_line: number; text: string }) => void;
  /** Ctrl/Cmd+click on a wikilink, or click on a rendered internal link; `beside`: a middle click (a new tab). */
  onOpenLink?: (target: string, opts?: { beside?: boolean }) => void;
}

export interface KandinskyEditor {
  view: EditorView;
  text(): string;
  setVim(on: boolean): void;
  /** Make the document this text (a reload from disk), changing only what differs. */
  setDoc(text: string, opts?: { keepUndo?: boolean; fromDisk?: boolean }): void;
  gotoLine(line: number): void;
  vimMode(): VimModeLabel;
  /** Raw Markdown source mode (live preview off). */
  sourceMode(): boolean;
  setSourceMode(raw: boolean): void;
  toggleSourceMode(): boolean;
  /** Error / warning counts, or null for a note (no language server). */
  problems(): Problems | null;
  /** Git blame beside the lines (null: away); `open` opens a commit. */
  setBlame(b: Blame | null, open: (hash: string, subject: string) => void): void;
  destroy(): void;
}

export const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path);

installImagePeek(); // Ctrl over a picture: shown large (lib/image-peek.ts); once, for every editor and view

export function createEditor(o: EditorOptions): KandinskyEditor {
  defineEx();
  yankToClipboard();
  defineWordMotions();
  let keepTimer: ReturnType<typeof setTimeout> | undefined;
  let last: Place | null = null;
  let keep = () => {}; // set once the view exists: remembers the place it is left at
  const vimSlot = new Compartment();
  const lang = new Compartment();
  const codeOpts = new Compartment();
  const lspSlot = new Compartment();
  const blameSlot = new Compartment();
  const md = isMarkdown(o.path);
  const viewRef: { view: EditorView | null } = { view: null };
  // null until a checker (the language server) has reported on the file: "No problems" only once something looked
  let lastProblems: Problems | null = null;
  const mdx = md ? noteExtensions(o.path, viewRef, o.onOpenLink) : null;

  const extensions: Extension[] = [
    // Some keyboards send a lowercase "z" even with Shift held. CodeMirror
    // then tries undo first. Honor the redo chord before its character map.
    Prec.highest(EditorView.domEventHandlers({
      keydown: (e, view) => {
        if (!e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || e.isComposing) return false;
        if ((isMac() ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey) || getCM(view)) return false;
        if (!view.state.readOnly) redo(view);
        return true;
      },
    })),
    // Escape leaves snippet fields AND still reaches vim. A completion still *pending* (sources
    // queried, no popup yet — every keystroke in a note) is dropped too: otherwise closeCompletion
    // eats the key and vim stays in insert. An open popup keeps Escape (closes only the popup).
    // An open completion list takes Enter first: before list continuation (a new "- [ ]" line) and
    // vim, which both bound it ahead of the list — the suggestion showed but Enter never took it.
    Prec.highest(keymap.of([{ key: "Enter", run: (v) => completionStatus(v.state) === "active" && acceptCompletion(v) }])),
    Prec.highest(keymap.of([{ key: "Escape", run: (v) => {
      clearSnippet(v);
      if (completionStatus(v.state) === "pending" || untouchedTaskList(v)) closeCompletion(v);
      return false;
    } }, { key: "Mod-Shift-v", run: (v) => { stashVisual(v); return false; } },
    // VS Code / Obsidian: Ctrl+H is find & replace (vim would take it as "left"); Ctrl+E toggles source mode in notes
    { key: "Mod-h", preventDefault: true, run: openReplace },
    ...(md ? [
      { key: "Mod-e", preventDefault: true, run: () => { window.dispatchEvent(new CustomEvent("kandinsky-toggle-source")); return true; } },
      { key: "Mod-Shift-h", preventDefault: true, run: (v: EditorView) => { formatNote(v, "highlight"); return true; } },
      { key: "Mod-Shift-x", preventDefault: true, run: (v: EditorView) => { formatNote(v, "rtl"); return true; } },
    ] : [])])),
    Prec.highest(EditorView.domEventHandlers({ paste: (_e, v) => { restoreVisual(v); return false; } })),
    desktopKeys, // before vim (first wins): see its comment
    md ? [] : [lspKeys, definitionClicks], // Ctrl+click a name: its definition, from the language server (definition.ts)
    // Live-preview's arrow keymap must precede vim (both Prec.highest; first wins) — see editor.js.
    mdx ? mdx.head : [],
    vimSlot.of(o.vim ? vim({ status: false }) : []),
    keymap.of([
      { key: "Mod-s", preventDefault: true, run: () => { o.onSave?.(); return true; } },
    ]),
    kandinskyTheme,
    ansiColors(), // before highlightSpecialChars: a hidden ESC [ … m is not drawn as a special character
    history(),
    drawnSelection(), // drawSelection() minus a rule that restyled the whole note on each focus change
    dropCursor(),
    // several cursors (Ctrl+D, Ctrl+Shift+L, Alt+click, a rectangle): off unless a state allows it
    EditorState.allowMultipleSelections.of(true),
    rectangularSelection(),
    highlightSpecialChars(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    indentOnInput(),
    search({ top: true }),
    findPanel(),
    // Tab is the editor's (without a binding the key walked out of it): see tabKey
    keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, tabKey(md)]),
    md ? [mdx!.body, codeOpts.of(mdOptions(settings.config))] : codeExtensions(lang, codeOpts, lspSlot, settings.config, o.doc),
    blameSlot.of([]),
    // \cite{ in LaTeX: the Library next to texlab's own completions
    /\.tex$/i.test(o.path) ? [texCite, mathPreview(() => settings.config?.editor.math_preview ?? true, true)] : [],
    EditorView.updateListener.of((u) => {
      if (u.docChanged) {
        // A hidden editor can reload while detached. Its last visible range
        // must never be saved with the replacement document's revision.
        if (last) last.anchor = undefined;
        const user = u.transactions.filter((t) => t.docChanged && t.annotation(Transaction.userEvent) !== undefined);
        o.onChange?.(user.length > 0, user.length > 0 && user.every((t) => t.isUserEvent("input.type") || t.isUserEvent("delete")),
          { before: u.startState.doc, changes: u.changes, after: u.state.doc });
      }
      if (u.focusChanged && u.view.hasFocus) o.onFocus?.();
      if (u.selectionSet) keep(); // the place it is left at (places.ts)
      if (!md && o.onProblems && u.transactions.some((t) => t.effects.some((e) => e.is(setDiagnosticsEffect)))) {
        const p = countProblems(u.state);
        if (p.errors !== lastProblems?.errors || p.warnings !== lastProblems?.warnings) { lastProblems = p; o.onProblems(p); }
      }
      if (o.onSelection && (u.selectionSet || (u.focusChanged && u.view.hasFocus))) {
        const { from, to } = u.state.selection.main, d = u.state.doc;
        o.onSelection({ from_line: d.lineAt(from).number, to_line: d.lineAt(to).number, text: d.sliceString(from, Math.min(to, from + SELECTION_TEXT_MAX)) });
      }
    }),
    editorMenu({ path: o.path, kind: md ? "note" : "code", onOpenLink: o.onOpenLink }),
    guestLock(), // a guest folder's window: read-only until its Edit switch (guest.svelte.ts)
    pluginHooks(o.path, md),
    // in code files the plugins' completions join the language's own (notes list theirs above)
    md ? [] : EditorState.languageData.of(() => [{ autocomplete: pluginCompletions(o.path, false) }]),
    linkClicks(o.onOpenLink),
    o.extraExtensions ?? [],
  ];

  let content = o.doc.replace(/\r\n?/g, "\n");
  const docText = Text.of(content.split("\n"));
  let anchor = md ? bodyStart(docText) : 0;
  const left = o.line === undefined && !o.caretEnd ? placeOf(o.path) : null; // where it was left last time
  if (o.line !== undefined) anchor = docText.line(Math.max(1, Math.min(o.line, docText.lines))).from;
  else if (o.caretEnd) anchor = Math.max(0, docText.length - (o.vim ? 1 : 0));
  else if (left) anchor = Math.min(left.head, docText.length);

  const range = left?.anchor;
  const restoreRange = !o.vim && left?.revision && range !== undefined && Number.isSafeInteger(range)
    && range >= 0 && range <= docText.length && left.head <= docText.length
    && left.revision === o.savedRevision?.(o.doc);

  // Build off-screen. CodeMirror consults document.fonts.ready during construction,
  // which can force layout of a half-built editor before its first measurement.
  const view = new EditorView({
    state: EditorState.create({ doc: docText, extensions, selection: restoreRange ? { anchor: range, head: anchor } : { anchor } }),
    scrollTo: o.line === undefined ? undefined : EditorView.scrollIntoView(anchor, { y: "center" }),
  });
  o.parent.appendChild(view.dom);
  viewRef.view = view;
  // Saves, recovery and the status bar read the same immutable document.
  // Cache only its latest string so undo history never retains full copies.
  let snapshot = docText;
  const readText = () => {
    if (snapshot !== view.state.doc) {
      snapshot = view.state.doc;
      content = snapshot.toString();
    }
    return content;
  };
  let destroyed = false;
  // The place is read while visible. A closing tab is detached before it is destroyed.
  // the caret now (a tab closed at once keeps it); the top line in the view's measure phase, as reading the scroll
  // position inside an update forces a layout on every key
  const readKey = {};
  const read = () => {
    if (!view.dom.isConnected) return;
    const { anchor, head } = view.state.selection.main;
    last = { head, top: last?.top ?? view.viewport.from, anchor: anchor === head ? undefined : anchor };
    view.requestMeasure({ key: readKey, read: (v) => { if (v.dom.isConnected && last) last = { ...last, top: topIn(v) }; } });
  };
  const savePlace = (p: Place) => {
    const line = view.state.doc.lineAt(Math.min(p.head, view.state.doc.length)).number;
    // Keep offsets and the disk revision only. Never copy selected text into
    // browser storage or select potentially unrelated text after an external edit.
    const revision = p.anchor !== undefined && view.state.doc.length <= 1_000_000
      ? o.savedRevision?.(readText()) : undefined;
    keepPlace(o.path, { head: p.head, top: p.top, line, ...(revision ? { anchor: p.anchor, revision } : {}) });
    return line;
  };
  // The old pane may survive a rename until its file watcher closes it. It must
  // neither recreate an old place on teardown nor overwrite the new pane's caret.
  let moved = false;
  const offMove = beforeReaderMove(o.path, () => {
    moved = true;
    clearTimeout(keepTimer);
    if (last) savePlace(last);
  });
  keep = () => { if (moved) return; read(); clearTimeout(keepTimer); keepTimer = setTimeout(() => {
    if (destroyed || !last) return;
    const line = savePlace(last);
    for (const f of placeHooks) f(o.path, line); // the other devices hear the line (lib/where.svelte.ts)
  }, 500); };
  let stopRestore: (() => void) | undefined;
  if (left && left.top > 0) {
    // after the first layout, and again once rendered blocks have their heights
    const top = Math.min(left.top, view.state.doc.length);
    const scroll = () => {
      if (!destroyed && view.state.doc === original && view.state.selection.main.head === anchor) {
        view.dispatch({ effects: EditorView.scrollIntoView(top, { y: "start" }) });
      }
    };
    const original = view.state.doc;
    const frame = requestAnimationFrame(scroll);
    const retry = setTimeout(() => { stopRestore?.(); scroll(); }, 400);
    // A scroll or click made while images load takes precedence over the old position.
    const cancel = () => stopRestore?.();
    const events = ["wheel", "pointerdown", "keydown", "touchstart"];
    for (const name of events) view.dom.addEventListener(name, cancel, { capture: true, passive: true });
    stopRestore = () => {
      cancelAnimationFrame(frame);
      clearTimeout(retry);
      for (const name of events) view.dom.removeEventListener(name, cancel, true);
      stopRestore = undefined;
    };
  }
  view.scrollDOM.addEventListener("scroll", keep, { passive: true });
  // Code languages load lazily (language-data splits one chunk per language).
  const desc = md ? null : LanguageDescription.matchFilename(languages, basename(o.path));
  desc?.load().then((support) => { if (!destroyed) view.dispatch({ effects: lang.reconfigure(support) }); },
    (err) => console.warn("[kandinsky] language load failed", o.path, err));
  if (!md) void lspFor(o.path).then((x) => { if (x && !destroyed) view.dispatch({ effects: lspSlot.reconfigure(x) }); },
    (err) => console.warn("[kandinsky] language server", o.path, err));
  exHooks.set(view, { save: o.onSave, quit: o.onQuit });
  // onSettings immediately replays the configuration used to create the
  // editor. Only subsequent changes need a new set of extensions.
  let subscribing = true;
  const offSettings = onSettings((cfg) => {
    if (subscribing) return;
    view.dispatch({ effects: [codeOpts.reconfigure(md ? mdOptions(cfg) : codeOptions(cfg)), ...(md ? [redecorate.of(null)] : [])] });
    remeasureText(view); // a text size set in Settings or by "zoom everything"
  });
  subscribing = false;
  // a pane's zoom changes its text size only (lib/pane-zoom.ts): CodeMirror sees a new box size, not new line heights,
  // and kept the old ones — the caret's coordinates stale, a completion list placed outside the editor (never shown)
  const onZoom = () => remeasureText(view);
  window.addEventListener(PANE_ZOOM_EVENT, onZoom);
  const offZoom = () => window.removeEventListener(PANE_ZOOM_EVENT, onZoom);
  // Changing the shell can change text metrics, but the Markdown is the same.
  const onShellLayout = () => { if (md && !destroyed) remeasureText(view); };
  window.addEventListener("kandinsky-layout", onShellLayout);
  const offShellLayout = () => window.removeEventListener("kandinsky-layout", onShellLayout);
  const offSpec = md ? onPropertySpec(() => view.dispatch({ effects: redecorate.of(null) })) : () => {};
  // links are coloured by whether their file exists (vault.ts's list): a list that arrived after the note was drawn, or a
  // note made, moved or deleted since, redraws them — else a link kept the colour it had when its line was last drawn
  const offVault = md ? onVaultChange(() => view.dispatch({ effects: redecorate.of(null) })) : () => {};
  // KaTeX, highlight.js and its languages share this listener.
  const offRenderer = md ? onRendererArrived(() => { view.dispatch({ effects: redecorate.of(null) }); view.requestMeasure(); }) : () => {};

  let rawMode = false;
  let vimOn = o.vim;
  let mode: VimModeLabel = o.vim ? "NORMAL" : "";
  let modeHandler: ((e: { mode?: string; subMode?: string }) => void) | null = null;
  const wireVim = () => {
    const cm = getCM(view);
    if (!cm || modeHandler) return;
    modeHandler = (e) => { mode = modeLabel(e); o.onVimMode?.(mode); };
    cm.on("vim-mode-change", modeHandler);
  };
  const unwireVim = () => {
    const cm = getCM(view);
    if (cm && modeHandler) cm.off("vim-mode-change", modeHandler);
    modeHandler = null;
  };
  if (vimOn) wireVim();
  o.onVimMode?.(mode);

  return {
    view,
    text: readText,
    setVim(on) {
      if (on === vimOn) return;
      if (!on) unwireVim();
      view.dispatch({ effects: vimSlot.reconfigure(on ? vim({ status: false }) : []) });
      vimOn = on;
      if (on) wireVim();
      mode = on ? "NORMAL" : "";
      o.onVimMode?.(mode);
    },
    setDoc(text, opts) {
      text = text.replace(/\r\n?/g, "\n"); // as the editor holds it: a CRLF file reloaded unchanged is no change
      const change = diff(readText(), text);
      if (!change) return;
      // only what differs: the caret, the folds, the scroll position and the problems' marks stay where they were.
      // What another program wrote is not a step of this editor's undo (`keepUndo`: what the person chose to bring in).
      const annotations = [
        ...(!opts?.keepUndo ? [Transaction.addToHistory.of(false)] : []),
        ...(!opts?.keepUndo || opts?.fromDisk ? [Transaction.remote.of(true)] : []),
      ];
      view.dispatch({ changes: change, annotations });
    },
    gotoLine(line) {
      stopRestore?.();
      const doc = view.state.doc;
      const l = doc.line(Math.max(1, Math.min(line, doc.lines)));
      // a line asked for inside the properties (a search hit in one) shows them as text: the one jump that may land there
      const raw = md && l.number <= frontmatterClose(doc) ? [showRawProperties.of(true)] : [];
      view.dispatch({ selection: { anchor: l.from }, effects: [EditorView.scrollIntoView(l.from, { y: "center" }), ...raw] });
      view.focus();
    },
    vimMode: () => mode,
    sourceMode: () => rawMode,
    setSourceMode(raw) {
      if (!md || !mdx || raw === rawMode) return;
      rawMode = raw;
      view.dispatch({ effects: mdx.liveSlot.reconfigure(raw ? [] : mdx.live) });
      view.dom.classList.toggle("is-source-mode", raw);
      remeasureText(view);
    },
    toggleSourceMode() {
      const next = !rawMode;
      this.setSourceMode(next);
      return rawMode;
    },
    setBlame: (b, open) => view.dispatch({ effects: blameSlot.reconfigure(b ? blameExtension(b, open) : []) }),
    problems: () => (md || !lastProblems ? null : countProblems(view.state)),
    destroy() {
      stopRestore?.();
      offMove();
      if (!moved) {
        read();
        if (last) savePlace(last);
      }
      clearTimeout(keepTimer);
      destroyed = true;
      offSettings();
      offZoom();
      offShellLayout();
      offSpec();
      offVault();
      offRenderer();
      unwireVim();
      exHooks.delete(view);
      view.destroy();
    },
  };
}

/** Line heights and character widths measured again, as CodeMirror does itself once web fonts load (its own
 *  `mustMeasureContent = "refresh"`): a size from a CSS variable changes no box CodeMirror watches. */
function remeasureText(view: EditorView): void {
  (view as unknown as { viewState: { mustMeasureContent: boolean | "refresh" } }).viewState.mustMeasureContent = "refresh";
  view.requestMeasure();
}
