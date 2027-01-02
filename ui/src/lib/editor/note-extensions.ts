// What a note's editor adds to the shared base (create.ts): the live preview (live/live-preview.js + KaTeX) with
// Kandinsky's renderers, Obsidian's folds, list continuation, the typing aids and their completions, files pasted or
// dropped saved beside the note, and the settings-driven options (heading folds, typewriter scrolling).
import { basename, dirOf, shownName } from "../paths";
import { renameTo } from "../rename-file";
import { editingTitle, headingRepeats, headingTitle } from "./heading-title";
import { noteHtml } from "./big-html";
import { extractDropUriHint, takeFiles } from "../attach";
import { attachAt, attachments } from "./note-attachments";
export { attachAt } from "./note-attachments";
import { closeDisplayMath } from "./display-math";
import { wikilinkSource, slashSource, citeSource, citeApplies, taskSource, continueList, backspaceMarkup, taskShortForms, type TaskCompletion } from "./md-complete";
import { taskIconEl } from "../task-complete";
import { taskChips } from "./task-chips";
import { tickTaskLine } from "./task-tick";
import { settings } from "../settings.svelte";
import type { WorkspaceConfig } from "../types";
import { Compartment, Prec, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { createInlinePropsHost, type InlinePropsHost } from "../inline-properties-mount.svelte";
import { extractFrontmatterIcon } from "../folder-colors.svelte";
import { propsPanel } from "../properties-panel.svelte";
import { isNotionShell } from "../shell-mode.svelte";
import { foldGutter, foldNodeProp, foldKeymap } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import type { MarkdownConfig } from "@lezer/markdown";
import { obsidianMarkdown, AnyTaskStatus } from "./live/obsidian-syntax.js";
import { livePreview, bodyStart, frontmatterClose, redecorate } from "./live/live-preview.js";
import { equationLabelNow, equationTarget, linkText, noteEquations, numberedTex, refOf, texKey, type Equations } from "../equations";
import { doiLinkMark } from "../doi-links";
import { readText } from "../vault-files";
import { katexNow, loadMath, renderMathInto } from "../math";
import { enhanceNotionProperties, scanExtraEquations } from "./pigment-pills";
import { highlightCode } from "../highlight";
import { blockHtml, inlineHtml } from "../markdown";
import { resolveLink, resolveOrBeside, vaultReady } from "../vault";
import { vaultFileDrag, VAULT_DRAG } from "../explorer/drag";
import { propertiesChip, propertiesElement } from "../properties";
import { propertySpec, watchPropertySpec } from "../property-spec.svelte";
import { blobUrlNow, warm, PLACEHOLDER } from "../raw";
import { hydrateRendered } from "../hydrate";
import { hydrateTables, tableSourceKeymap } from "./table-edit";
import { followLinksIn } from "../rendered-links";
import { hoverSync } from "./hover-sync";
import { mentions, entitySource } from "./mentions";
import { nlDateSource } from "../nl-dates";
import { noteSuggestions } from "./suggest";
import { expressions } from "./expr";
import { mathPreview } from "./math-preview";
import { LOG_ENTRY, logLines } from "./log-lines";
import { pluginCompletions, pluginCompletionApplies } from "./plugin-hooks";
import { gatedCompletion, syncSource } from "./completion-gate";
import { completionTab } from "./tab-keys";
import { citing, mdSymbols } from "./completion-sources";
import { figureCaptions } from "./figure-captions";
import { watching } from "./watching";
import { slashMenuExtension } from "./slash-menu";
import { floatingToolbarExtension } from "./floating-toolbar";
import { handleRichHtmlPaste, pasteLink } from "./html-paste";
import { app } from "../state.svelte";
import { blockGutterExtension } from "./block-gutter";
import { bidiExtension } from "./bidi";
import { headingFoldsExtension } from "./heading-folds";
import { typewriter, zenScrollExtension } from "./zen-scroll";
import { codeFenceChromeExtension } from "../code-fence-chrome";
import { richBlocksExtension } from "./rich-blocks";

// Fold like Obsidian: headings and lists only. lang-markdown makes every multi-line block foldable,
// which put arrows beside ordinary paragraphs; lists inside the frontmatter are YAML, not lists.
const listFold = (node: { from: number; to: number }, state: EditorState) =>
  node.from < bodyStart(state.doc) ? null : { from: state.doc.lineAt(node.from).to, to: node.to };
const obsidianFolds: MarkdownConfig = {
  props: [foldNodeProp.add({
    "Paragraph Blockquote FencedCode CodeBlock HTMLBlock Table BlockMath LinkReference CommentBlock ProcessingInstructionBlock": () => null,
    "BulletList OrderedList ListItem": listFold,
  })],
};

class PageEmblemWidget extends WidgetType {
  constructor(readonly glyph: string) {
    super();
  }
  eq(other: PageEmblemWidget): boolean {
    return other.glyph === this.glyph;
  }
  toDOM(view: EditorView): HTMLElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "page-emblem";
    btn.textContent = this.glyph;
    btn.title = "Change page icon";
    btn.setAttribute("aria-label", "Change page icon");
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = btn.getBoundingClientRect();
      view.dom.dispatchEvent(
        new CustomEvent("kandinsky-icon-picker", {
          bubbles: true,
          detail: { x: rect.left, y: rect.bottom + 6, el: btn },
        }),
      );
    });
    return btn;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

function resolveNoteEmblem(state: EditorState): string {
  const raw = extractFrontmatterIcon(state.doc.sliceString(0, Math.min(state.doc.length, 2500)));
  return raw.toLowerCase() === "none" ? "" : raw;
}

function buildPageEmblemDeco(state: EditorState, path: string): DecorationSet {
  const inlineOn = (settings.config?.editor.inline_title ?? true) && !headingRepeats(state, shownName(path));
  if (inlineOn) return Decoration.none;
  const doc = state.doc;
  const fmClose = frontmatterClose(doc);
  let h1Line: { from: number; to: number; text: string } | null = null;
  for (let n = fmClose + 1; n <= Math.min(doc.lines, fmClose + 12); n++) {
    const line = doc.line(n);
    if (!line.text.trim()) continue;
    if (/^#[ \t]+\S/.test(line.text)) h1Line = line;
    break;
  }
  if (!h1Line) return Decoration.none;
  const glyph = resolveNoteEmblem(state);
  if (!glyph) return Decoration.none;
  const m = /^(#[ \t]+)/.exec(h1Line.text);
  if (!m) return Decoration.none;
  const prefixEnd = h1Line.from + m[1].length;
  const inPrefix = state.selection.ranges.some((r) => r.from < prefixEnd && r.to >= h1Line.from);
  if (inPrefix) return Decoration.none;
  return Decoration.set([
    Decoration.widget({ widget: new PageEmblemWidget(glyph), side: -1 }).range(prefixEnd),
  ]);
}

export function redecorateEditor(view: EditorView | null | undefined): void {
  view?.dispatch({ effects: redecorate.of(null) });
}

export function noteExtensions(
  path: string,
  viewRef: { view: EditorView | null },
  onOpenLink?: (target: string, opts?: { beside?: boolean }) => void,
): { head: Extension; body: Extension; liveSlot: Compartment; live: Extension } {
  const dir = dirOf(path);
  const isLog = () => {
    const logs = (settings.config?.log_dir ?? "notes/log").replace(/^\/+|\/+$/g, "");
    // logs at the vault's top: a day's note by its name, as the core reads one (captures.rs `log_day`)
    return logs ? path.startsWith(`${logs}/`) : /^\d{4}-\d{2}-\d{2}\.md$/.test(basename(path));
  };
  watchPropertySpec(); // the inline table's kinds; once for the app
  // one redraw per editor: the DOI lookups keep it to redraw this editor when the library changes (doi-links.ts)
  const redraw = () => viewRef.view?.dispatch({ effects: redecorate.of(null) });
  const resolveAttachment = (src: string): string => {
    if (/^(https?:|data:|blob:)/.test(src)) return src;
    const known = resolveLink(src, dir);
    const now = known && blobUrlNow(known);
    if (now) return now;
    // Fetch with the API header, then patch the <img> in place (a mutation inside a widget's
    // own DOM, which CodeMirror ignores — see ImageWidget in live-preview.js). A file that does
    // not exist gets an invalid src, so the widget swaps in its "missing" chip.
    const patch = (url: string) =>
      viewRef.view?.dom.querySelectorAll<HTMLImageElement>("img.cm-embed-image").forEach((img) => {
        if (img.alt === src) img.src = url;
      });
    void vaultReady().then(() => warm(resolveOrBeside(src, dir))).then(patch, () => patch("about:invalid"));
    return PLACEHOLDER;
  };
  // the note's numbered equations, once per text (lib/equations.ts + standalone env/tag scan)
  let eqs: { doc: unknown; of: Equations; extra: Map<string, { num: string; line: number }> } | null = null;
  const equationsBundle = (state: EditorState) => {
    if (eqs?.doc !== state.doc) {
      const text = state.doc.toString();
      const of = noteEquations(text);
      eqs = { doc: state.doc, of, extra: scanExtraEquations(text, of.byId) };
    }
    return eqs;
  };
  const equationsOf = (state: EditorState): Equations => equationsBundle(state).of;
  const resolveLocalEq = (state: EditorState, id: string): string | null => {
    const b = equationsBundle(state);
    const own = refOf(b.of, id);
    if (own) return own;
    const ext = b.extra.get(id)?.num;
    return ext ? `(${ext})` : null;
  };
  const renderNoteMath = (host: HTMLElement, source: string, block: boolean, state?: EditorState) => {
    const resolved = source.replace(/\\eqref\{([^}]+)\}/g, (_m, rawId: string) => {
      const id = rawId.trim();
      const label = (state ? resolveLocalEq(state, id) : null) ?? `(${id})`;
      return `\\text{${label}}`;
    });
    const compat = block
      ? resolved.replace(/\\label\{[^}]*\}/g, "").replace(/\\(begin|end)\{(equation|align|gather|multline|eqnarray)(\*?)\}/g, (_m, be: string, env: string) =>
          env === "equation" || env === "multline" ? "" : `\\${be}{${env === "align" || env === "eqnarray" ? "aligned" : "gathered"}}`)
      : resolved;
    renderMathInto(host, compat, block);
    if (!katexNow()) {
      void loadMath().then(() => {
        // loadMath draws pending formulas on the page. Only a detached
        // preview can still need drawing here.
        if (host.querySelector(".math-pending")) renderMathInto(host, compat, block);
        viewRef.view?.requestMeasure();
      }).catch(() => { /* Keep the editable formula source if unavailable. */ });
    }
  };
  const unmount = new WeakMap<HTMLElement, () => void>(); // a rendered block's views, per widget host
  let inlinePropsHost: InlinePropsHost | null = null;
  let inlinePropsView: EditorView | null = null;
  const getInlineView = () => viewRef.view ?? inlinePropsView;
  // InlineProperties reads the YAML only. Avoid serializing the entire
  // document for every body edit or selection change in a long note.
  const updateProperties = ({ doc }: EditorState) => {
    if (!inlinePropsHost) return;
    const end = frontmatterClose(doc);
    inlinePropsHost.update(end ? doc.sliceString(0, doc.line(end).to) : "", getInlineView, onOpenLink);
  };
  const titleCleanups = new Set<() => void>();
  const [liveField, liveKeys] = livePreview({
    renderMath: renderNoteMath,
    mathReady: () => Boolean(katexNow()),
    highlightCode,
    resolveAttachment,
    linkResolves: (target: string) => target.trim().startsWith("#") || !!resolveLink(target, dir), // `#…`: this note
    // Obsidian's inline title: the file name above the first line (Settings → editor.inline_title)
    inlineTitle: (state) => {
      if (!(settings.config?.editor.inline_title ?? true)) return null;
      const name = shownName(path);
      // the note's own `# name` is the title; and while that heading is being edited (heading-title.ts renames after)
      if (headingRepeats(state, name) || editingTitle(state)) return null;
      const glyph = resolveNoteEmblem(state);
      return { key: `${name}\u0000${glyph}`, render: () => titleInput(path, name, glyph, viewRef, titleCleanups) };
    },
    inlineHtml: (source: string) => inlineHtml(source, dir) || null,
    toggleTask: tickTaskLine, // a box ticks as on Home: done date, next occurrence
    // the YAML between the fences: Notion/Obsidian's Properties rows in the note (`inline`), else one faint
    // "Properties" line (`hidden`; `panel` edits them beside the note). Keyed by mode + text.
    noteProperties: (fm: string) => {
      const mode = settings.config?.editor.properties ?? "inline";
      const panelVisible = mode === "panel" || propsPanel.open;
      if (panelVisible || mode === "hidden") {
        if (!fm) return null;
        const yaml = fm.replace(/^---\r?\n/, "").replace(/\r?\n(---|\.\.\.)\s*$/, "");
        return { key: `folded:${fm}`, render: () => propertiesChip(yaml) };
      }
      if (isNotionShell()) {
        return {
          // no frontmatter text in the key: a new key re-parents the shared host and blurs the field being edited;
          // the ViewPlugin below already pushes each new text into the host
          key: `notion-inline:${propertySpec.version}`,
          render: () => {
            if (!inlinePropsHost) inlinePropsHost = createInlinePropsHost(fm, getInlineView, onOpenLink);
            else inlinePropsHost.update(fm, getInlineView, onOpenLink);
            const slot = document.createElement("div");
            slot.className = "cm-notion-props-slot";
            slot.appendChild(inlinePropsHost.el);
            return slot;
          },
        };
      }
      if (!fm) return null;
      const yaml = fm.replace(/^---\r?\n/, "").replace(/\r?\n(---|\.\.\.)\s*$/, "");
      return { key: `inline:${propertySpec.version}:${fm}`, render: () => enhanceNotionProperties(propertiesElement(yaml, dir, (t) => onOpenLink?.(t)), yaml) };
    },
    // a log entry with a file under it stays a timeline line, its embed a chip (log-lines.ts), not the reader's block
    blockHtml: (source: string, state: EditorState) => {
      if (isLog() && LOG_ENTRY.test(source)) return null;
      // display math (lib/equations.ts): its labels out, its number (counted over the whole note) drawn on it
      if (!/^[ \t>]*(\$\$|\\\[|\\begin\{(equation|align|gather|multline|eqnarray)\*?})/.test(source)) return blockHtml(source, dir);
      const b = equationsBundle(state);
      const lbl = /\\label\{([^}]+)\}/.exec(source)?.[1]?.trim();
      const num = b.of.byTex.get(texKey(source)) ?? (lbl ? b.extra.get(lbl)?.num : undefined);
      const withEqrefs = source.replace(/\\eqref\{([^}]+)\}/g, (_m, rawId: string) => {
        const id = rawId.trim();
        return `\\text{${resolveLocalEq(state, id) ?? `(${id})`}}`;
      });
      return blockHtml(numberedTex(withEqrefs, num), dir);
    },
    linkLabel: (state: EditorState, target: string) => {
      const eq = equationTarget(target);
      if (!eq) return null;
      if (!eq[0]) return resolveLocalEq(state, eq[1]);
      const path = resolveLink(eq[0], dir);
      if (!path) return null;
      const n = equationLabelNow(path, eq[1], readText, () => viewRef.view?.dispatch({ effects: redecorate.of(null) }));
      return n ? linkText(eq[0], n) : null;
    },
    linkMark: (url: string) => doiLinkMark(url, redraw),
    hydrateBlock: (host: HTMLElement) => { unmount.set(host, hydrateRendered(host, path)); hydrateTables(host, viewRef); followLinksIn(host, path); },
    releaseBlock: (host: HTMLElement) => unmount.get(host)?.(), // the widget's DOM is gone for good (not a hidden tab)
  });
  const pageEmblemField = StateField.define<DecorationSet>({
    create(state) {
      return buildPageEmblemDeco(state, path);
    },
    update(value, tr) {
      if (!tr.docChanged && !tr.selection && !tr.effects.some((e) => e.is(redecorate))) return value;
      return buildPageEmblemDeco(tr.state, path);
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  const liveSlot = new Compartment();
  const live: Extension = [
    liveField,
    pageEmblemField,
    ViewPlugin.fromClass(class {
      constructor(view: EditorView) {
        inlinePropsView = view;
        updateProperties(view.state);
      }
      update(u: ViewUpdate) {
        if (u.docChanged) updateProperties(u.state);
      }
      destroy() {
        inlinePropsView = null;
        inlinePropsHost?.destroy();
        inlinePropsHost = null;
      }
    }),
    richBlocksExtension(onOpenLink),
    figureCaptions(equationsOf),
    taskChips(() => settings.config?.editor.task_chips ?? true),
    logLines(isLog),
    ViewPlugin.define(() => ({
      destroy() {
        for (const clean of [...titleCleanups]) clean();
        titleCleanups.clear();
      },
    })),
  ];
  let shiftHeld = false;
  return {
    head: liveKeys,
    liveSlot,
    live,
    body: [
      // One URL paste handler. The language's default would run before our
      // literal-paste, multi-cursor and Markdown escaping checks below.
      markdown({ base: markdownLanguage, extensions: [...obsidianMarkdown, obsidianFolds, AnyTaskStatus], addKeymap: false, pasteURLAsLink: false, htmlTagLanguage: noteHtml() }),
      Prec.high(keymap.of([{ key: "Enter", run: (v) => closeDisplayMath(v) || continueList(v) }, { key: "Backspace", run: backspaceMarkup }])),
      tableSourceKeymap(),
      taskShortForms,
      liveSlot.of(live),
      hoverSync(dir),
      expressions(path),
      headingTitle(path),
      mathPreview(() => settings.config?.editor.math_preview ?? true),
      watching(),
      slashMenuExtension(),
      floatingToolbarExtension(() => settings.config?.editor.floating_toolbar ?? true),
      blockGutterExtension(),
      bidiExtension(),
      zenScrollExtension(),
      codeFenceChromeExtension(),
      mentions,
      noteSuggestions(path),
      // paste / drop files → saved beside the note (editor.attachment_folder) and embedded
      attachments,
      EditorView.domEventHandlers({
        keydown: (e) => { shiftHeld = e.shiftKey; return false; },
        keyup: (e) => { shiftHeld = e.shiftKey; return false; },
        blur: () => { shiftHeld = false; return false; },
        paste: (e, view) => {
          if (view.state.readOnly) return false;
          // 1. a URL pasted over selected text makes a link (Obsidian)
          // In Vim, Ctrl+Shift+V is the regular paste chord for a visual selection.
          if (pasteLink(view, e.clipboardData, shiftHeld && !app.vimEnabled)) {
            e.preventDefault();
            return true;
          }
          // 2. rich HTML paste (web, Google Docs, Word), skipping image-only clipboard wrappers
          if ((settings.config?.editor.rich_paste ?? true) && handleRichHtmlPaste(e, view, shiftHeld)) {
            return true;
          }
          // 3. image / file clipboard paste attaches files beside the note
          const files = takeFiles(e);
          if (!files) return false;
          const at = view.state.selection.main.head;
          void attachAt(view, path, files, at);
          return true;
        },
        dragover: (e, view) => {
          if (view.state.readOnly || !vaultFileDrag(e.dataTransfer)) return false;
          e.dataTransfer.dropEffect = "copy";
          return true;
        },
        drop: (e, view) => {
          if (view.state.readOnly) return false;
          if (vaultFileDrag(e.dataTransfer)) {
            const file = e.dataTransfer.getData(VAULT_DRAG);
            if (!file || /[\r\n\0]/.test(file)) return true;
            // Full vault paths disambiguate notes with the same name. Keep the
            // path verbatim on Shift or if it would introduce link syntax.
            const target = file.replace(/\.md$/, "");
            const insert = e.shiftKey || /[\[\]#|%]/.test(file) ? file : `[[${target.includes(".") ? file : target}]]`;
            const from = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
            view.dispatch({ changes: { from, insert }, selection: { anchor: from + insert.length }, userEvent: "input.drop" });
            view.focus();
            return true;
          }
          const uriHint = extractDropUriHint(e);
          const files = takeFiles(e);
          if (!files) return false;
          const at = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
          void attachAt(view, path, files, at, "drop", uriHint);
          return true;
        },
      }),
      // Obsidian/Notion typing aids; each source checks its setting per call (live on/off)
      gatedCompletion([
        wikilinkSource(path),
        syncSource(slashSource),
        taskSource,
        { applies: (ctx) => citing() && citeApplies(ctx), answer: citeSource(true) },
        entitySource,
        nlDateSource,
        { applies: (ctx) => pluginCompletionApplies(ctx, true), answer: pluginCompletions(path, true) },
        syncSource(mdSymbols),
      ], {
        icons: false,
        // a task field's row: the app's own icon before its plain name (no emoji in the list)
        addToOptions: [{ render: (c) => ("task" in c ? taskIconEl((c as TaskCompletion).task.icon) : null), position: 20 }],
        optionClass: (c) => ("task" in c ? "cm-task-row" : ""),
      }),
      completionTab,
      EditorView.lineWrapping,
      ViewPlugin.define(() => ({
        destroy: () => {
          inlinePropsHost?.destroy();
          inlinePropsHost = null;
        },
      })),
      EditorView.contentAttributes.of({ class: "markdown", spellcheck: "true" }),
      EditorView.editorAttributes.of({ class: "live-cm", "data-note": path }), // data-note: links resolve from here (lib/preview.ts)
    ],
  };
}

/** Settings-driven markdown options (heading folds); reconfigured live like codeOptions. */
export function mdOptions(c: WorkspaceConfig | null): Extension {
  return [
    (c?.editor.fold_headings ?? true) ? [foldGutter({ openText: "▾", closedText: "▸" }), keymap.of(foldKeymap), headingFoldsExtension()] : [],
    c?.editor.typewriter ? typewriter : [], // zen-scroll.ts; the page menu's toggle uses the same extension
  ];
}

/** The inline title as a field: the note's name, renamed in place — Enter (or leaving the field) renames the file,
 *  Esc puts the name back. A textarea grown to its text, so a long name wraps (an input cut it off on a phone). The editor ignores the widget's events (live-preview's InlineTitleWidget), so the field's
 *  keys and clicks are its own. */
function titleInput(
  path: string,
  name: string,
  glyph = "",
  viewRef?: { view: EditorView | null },
  titleCleanups?: Set<() => void>,
): HTMLElement {
  const h = document.createElement("textarea");
  h.className = "inline-title";
  h.dir = "auto";
  h.value = name;
  h.rows = 1;
  // Native sizing follows wrapping and font changes without an extra
  // resize observer or a synchronous layout on every title keystroke.
  const nativeSizing = CSS.supports("field-sizing", "content");
  if (nativeSizing) h.style.setProperty("field-sizing", "content");
  const fit = nativeSizing ? null : fitTitleFallback(h, viewRef, titleCleanups);
  h.addEventListener("input", () => {
    h.value = h.value.replace(/[\r\n]+/g, " ");
    fit?.();
  });
  h.spellcheck = false;
  h.setAttribute("aria-label", "The note's name: type to rename it");
  h.title = "The note's name: type here and press Enter to rename it";
  let done = false;
  const reset = () => { h.value = name; fit?.(); };
  const commit = () => {
    if (done) return;
    done = true;
    if (h.value.trim() && h.value.trim() !== name) void renameTo(path, h.value).then((ok) => { if (!ok) reset(); });
    else reset();
  };
  h.addEventListener("focus", () => { done = false; });
  h.addEventListener("keydown", (e) => {
    e.stopPropagation(); // the app's keys (vim, shortcuts) stay out of the field
    if (e.key === "Enter") { e.preventDefault(); commit(); h.blur(); }
    else if (e.key === "Escape") { e.preventDefault(); done = true; reset(); h.blur(); }
  });
  h.addEventListener("blur", commit);
  if (!glyph) return h;
  const wrap = document.createElement("div");
  wrap.className = "inline-title-wrap";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "page-emblem";
  btn.textContent = glyph;
  btn.title = "Change page icon";
  btn.setAttribute("aria-label", "Change page icon");
  btn.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = btn.getBoundingClientRect();
    (viewRef?.view?.dom ?? btn).dispatchEvent(
      new CustomEvent("kandinsky-icon-picker", {
        bubbles: true,
        detail: { x: rect.left, y: rect.bottom + 6, el: btn },
      }),
    );
  });
  wrap.append(btn, h);
  return wrap;
}

function fitTitleFallback(
  h: HTMLTextAreaElement,
  viewRef?: { view: EditorView | null },
  titleCleanups?: Set<() => void>,
): () => void {
  let raf = 0;
  let lastH = "";
  let cleaned = false;
  let contentDom: Element | null = null;
  let mo: MutationObserver | null = null;
  let ro: ResizeObserver | null = null;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    ro?.disconnect();
    ro = null;
    mo?.disconnect();
    mo = null;
    titleCleanups?.delete(cleanup);
  };
  const fitNow = () => {
    if (cleaned || !h.isConnected) return;
    const prev = h.style.height;
    h.style.height = "auto";
    const sh = h.scrollHeight;
    if (sh <= 0) {
      h.style.height = prev;
      return;
    }
    const next = `${sh}px`;
    if (next !== lastH) {
      lastH = next;
      h.style.height = next;
    } else {
      h.style.height = prev;
    }
  };
  const scheduleFit = () => {
    if (cleaned || raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (contentDom && !contentDom.contains(h)) {
        cleanup();
        return;
      }
      fitNow();
    });
  };
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(scheduleFit);
    ro.observe(h); // attached, and at each new width
  }
  titleCleanups?.add(cleanup);
  queueMicrotask(() => {
    if (cleaned) return;
    contentDom = viewRef?.view?.contentDOM ?? h.closest(".cm-content");
    if (contentDom && !contentDom.contains(h)) {
      cleanup();
      return;
    }
    if (contentDom && typeof MutationObserver !== "undefined") {
      mo = new MutationObserver(() => {
        if (contentDom && !contentDom.contains(h)) cleanup();
      });
      mo.observe(contentDom, { childList: true });
    }
  });
  return fitNow;
}
