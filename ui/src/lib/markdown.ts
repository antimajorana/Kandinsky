// Reading-view markdown: markdown-it + KaTeX + Obsidian flavour (wikilinks, embeds, ==mark==,
// callouts, task lists, #tags). Also feeds the live-preview editor's rendered blocks (blockHtml).
import { escapeHtml } from "./text";
import MarkdownIt from "markdown-it";
import type { StateInline, StateBlock, StateCore } from "markdown-it";
import { mathToString } from "./math";
import { highlightToHtml } from "./highlight";
import { onRendererArrived } from "./lazy-render";
import DOMPurify from "dompurify";
import { resolveRel, IMAGE_RE } from "./paths";
import { onVaultChange, resolveLink, resolveOrBeside } from "./vault";
import { onSettings } from "./settings.svelte";
import { wikilinkAt } from "./wikilink-syntax";
import { tagAt, tagMayFollow } from "./tag-syntax";
import { keepCapped } from "./capped";
import { displayClosed } from "./math-close";
import { equationTarget, FIGURE_LINE, figureCaption, noteEquations, numberedTex, refOf, texKey, type Equations } from "./equations";
import { scanExtraEquations } from "./editor/pigment-pills";

export { resolveRel };

const esc = escapeHtml;

// --- math: $…$ inline, $$…$$ block (pandoc-ish rules: no space inside the delimiters) ----------
function mathInline(state: StateInline, silent: boolean): boolean {
  const src = state.src, start = state.pos;
  if (src.charCodeAt(start) !== 0x24 /* $ */) return false;
  if (src.charCodeAt(start + 1) === 0x24) {
    // inline $$…$$ inside a paragraph: display math on its own
    const end = src.indexOf("$$", start + 2);
    if (end < 0) return false;
    if (!silent) { const t = state.push("math_block_inline", "math", 0); t.content = src.slice(start + 2, end); }
    state.pos = end + 2;
    return true;
  }
  const next = src.charCodeAt(start + 1);
  if (!next || next === 0x20 || next === 0x09) return false;
  let end = start + 1;
  while ((end = src.indexOf("$", end)) >= 0) {
    if (src.charCodeAt(end - 1) === 0x5c /* \ */) { end++; continue; }
    break;
  }
  if (end < 0 || end === start + 1) return false;
  const before = src.charCodeAt(end - 1);
  if (before === 0x20 || before === 0x09) return false;
  const after = src.charCodeAt(end + 1);
  if (after >= 0x30 && after <= 0x39) return false; // "$5 and $6" is money, not math
  // punctuation right after the formula stays on its line with it ("jump line … after latex")
  const glue = /^[.,;:!?)\]’”]+/.exec(src.slice(end + 1, end + 5))?.[0] ?? "";
  if (!silent) { const t = state.push("math_inline", "math", 0); t.content = src.slice(start + 1, end); t.info = glue; }
  state.pos = end + 1 + glue.length;
  return true;
}

/** Display math between `open` and `close`: `$$…$$` (Obsidian) and `\\[…\\]` (LaTeX). */
const mathBlockOf = (open: string, close: string) => function mathBlock(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  const src = state.src;
  const lineStart = (l: number) => state.bMarks[l] + state.tShift[l];
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  if (src.slice(lineStart(startLine), lineStart(startLine) + open.length) !== open) return false;
  // no closer before the next heading or the end: plain text, not the rest of the note as math
  const closed = (from: number) => displayClosed((a, b) => src.slice(a, b), src.length, from, close);
  if (!closed(lineStart(startLine) + open.length)) return false;
  if (silent) return true;
  // The closer is the next `$$` anywhere (mid-line included), as in Obsidian and in the editor's
  // BlockMath parser (obsidian-syntax.js): both must pair delimiters the same way.
  let from0 = lineStart(startLine) + open.length;
  let line = startLine;
  for (;;) {
    const first = line;
    let end = -1;
    for (let from = from0; line < endLine; line++, from = lineStart(line)) {
      if (line > first && state.sCount[line] < state.blkIndent && lineStart(line) < state.eMarks[line]) { line--; break; }
      const idx = src.indexOf(close, from);
      if (idx >= 0 && idx < state.eMarks[line]) { end = idx; break; }
    }
    line = Math.min(line, endLine - 1);
    // content line by line, so container prefixes (`> `, list indent) never reach the TeX
    const parts: string[] = [];
    for (let l = first; l <= line; l++) parts.push(src.slice(l === first ? from0 : lineStart(l), l === line && end >= 0 ? end : state.eMarks[l]));
    const t = state.push("math_block", "math", 0);
    t.block = true;
    t.content = parts.join("\n").trim();
    t.map = [first, line + 1];
    t.markup = open;
    state.line = line + 1;
    if (end < 0) return true;
    const rest = src.slice(end + close.length, state.eMarks[line]);
    const reopen = rest.trimStart().startsWith(open) && closed(end + close.length + rest.length - rest.trimStart().length + open.length) ? rest.length - rest.trimStart().length + open.length : -1;
    if (reopen >= 0) { from0 = end + close.length + reopen; continue; } // `$$$$`: the next formula opens here
    if (!rest.trim()) return true;
    // prose after the closer (`$$which in space…`) is a paragraph, continued by the following lines
    let last = line;
    while (last + 1 < endLine && !state.isEmpty(last + 1) && !src.startsWith(open, lineStart(last + 1))) last++;
    const lines = [rest];
    for (let l = line + 1; l <= last; l++) lines.push(src.slice(lineStart(l), state.eMarks[l]));
    state.push("paragraph_open", "p", 1).map = [line, last + 1];
    const inl = state.push("inline", "", 0);
    inl.content = lines.join("\n").trim();
    inl.map = [line, last + 1];
    inl.children = [];
    state.push("paragraph_close", "p", -1);
    state.line = last + 1;
    return true;
  }
};

const ENV_OPEN_RE = /^\\begin\{(equation|align|gather|multline|eqnarray)(\*?)\}/;
function mathEnvBlock(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  const src = state.src;
  const lineStart = (l: number) => state.bMarks[l] + state.tShift[l];
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const firstSlice = src.slice(lineStart(startLine), state.eMarks[startLine]);
  const env = ENV_OPEN_RE.exec(firstSlice);
  if (!env) return false;
  const close = `\\end{${env[1]}${env[2]}}`;
  if (!displayClosed((a, b) => src.slice(a, b), src.length, lineStart(startLine) + env[0].length, close)) return false;
  if (silent) return true;
  let line = startLine;
  let end = firstSlice.indexOf(close, env[0].length);
  if (end >= 0) end += lineStart(startLine);
  else {
    for (line = startLine + 1; line < endLine; line++) {
      const idx = src.indexOf(close, lineStart(line));
      if (idx >= 0 && idx < state.eMarks[line]) { end = idx; break; }
    }
  }
  line = Math.min(line, endLine - 1);
  const parts: string[] = [];
  for (let l = startLine; l <= line; l++) parts.push(src.slice(lineStart(l), state.eMarks[l]));
  const t = state.push("math_block", "math", 0);
  t.block = true;
  t.content = parts.join("\n").trim();
  t.map = [startLine, line + 1];
  t.markup = env[0];
  state.line = line + 1;
  return true;
}

function eqrefInline(state: StateInline, silent: boolean): boolean {
  const src = state.src, start = state.pos;
  if (src.charCodeAt(start) !== 0x5c /* \ */ || src.slice(start, start + 7) !== "\\eqref{") return false;
  const close = src.indexOf("}", start + 7);
  if (close < 0 || close === start + 7) return false;
  const id = src.slice(start + 7, close);
  if (/[\n{}]/.test(id) || !id.trim()) return false;
  if (!silent) {
    const t = state.push("eqref", "", 0);
    t.content = id.trim();
  }
  state.pos = close + 1;
  return true;
}

// --- wikilinks [[t|a]], embeds ![[x]], highlight ==x==, #tags ------------------------------------
function wikilink(state: StateInline, silent: boolean): boolean {
  const m = wikilinkAt(state.src, state.pos);
  if (!m) return false;
  if (!silent) {
    const t = state.push(m.embed ? "wiki_embed" : "wikilink", "", 0);
    t.meta = { target: m.target, alias: m.alias };
  }
  state.pos = m.end;
  return true;
}

function highlightMark(state: StateInline, silent: boolean): boolean {
  const src = state.src, start = state.pos;
  if (src.slice(start, start + 2) !== "==" || src.charCodeAt(start + 2) === 0x20) return false;
  const end = src.indexOf("==", start + 2);
  if (end < 0 || end === start + 2) return false;
  if (!silent) {
    state.push("mark_open", "mark", 1);
    const saved = state.posMax;
    state.pos = start + 2; state.posMax = end;
    state.md.inline.tokenize(state);
    state.posMax = saved;
    state.push("mark_close", "mark", -1);
  }
  state.pos = end + 2;
  return true;
}

function hashtag(state: StateInline, silent: boolean): boolean {
  const src = state.src, start = state.pos;
  if (src.charCodeAt(start) !== 0x23) return false;
  if (start > 0 && !tagMayFollow(src[start - 1], src[start - 2])) return false;
  const tag = tagAt(src.slice(start + 1, state.posMax));
  if (!tag) return false;
  if (!silent) { const t = state.push("hashtag", "", 0); t.content = tag; }
  state.pos = start + 1 + tag.length;
  return true;
}

// --- task lists + callouts (core passes over the token stream) -----------------------------------
function taskLists(state: StateCore): void {
  const toks = state.tokens;
  for (let i = 2; i < toks.length; i++) {
    const inline = toks[i];
    if (inline.type !== "inline" || toks[i - 1].type !== "paragraph_open" || toks[i - 2].type !== "list_item_open") continue;
    // any one status, as Obsidian reads it: ` ` open, anything else closed (`x`, `-` cancelled, `/`…), kept as `data-task`
    const m = /^\[([^\]\n\\])\]\s/.exec(inline.content);
    if (!m || !inline.children?.length) continue;
    const first = inline.children[0];
    if (first.type !== "text" || !first.content.startsWith(m[0].slice(0, 3))) continue;
    first.content = first.content.slice(3).replace(/^\s/, "");
    const box = new state.Token("html_inline", "", 0);
    const checked = m[1] !== " ";
    const label = inline.content.slice(m[0].length).trim() || "Task";
    // data-line: the to-do's 0-based line in the rendered text, so a view that knows its file can tick it (Markdown.svelte)
    box.content = `<input type="checkbox" class="task-checkbox" aria-label="${state.md.utils.escapeHtml(label)}" data-task="${state.md.utils.escapeHtml(m[1])}" data-line="${toks[i - 2].map?.[0] ?? -1}" disabled${checked ? " checked" : ""}>`;
    inline.children.unshift(box);
    toks[i - 2].attrJoin("class", `task-list-item${checked ? " is-checked" : ""}`);
    toks[i - 2].attrSet("data-task", m[1]);
    // mark the parent list too (Obsidian's class; its items keep their own bullets)
    for (let j = i - 3; j >= 0; j--) {
      if (toks[j].type === "bullet_list_open" || toks[j].type === "ordered_list_open") {
        if (toks[j].level === toks[i - 2].level - 1) { toks[j].attrJoin("class", "contains-task-list"); break; }
      }
    }
  }
}

// --- a numbered equation's block id (lib/equations.ts): the `^id` paragraph after a display is not text ---------------
function equationIds(state: StateCore): void {
  const t = state.tokens;
  for (let i = 0; i + 3 < t.length; i++) {
    if (t[i].type === "math_block" && t[i + 1].type === "paragraph_open" && t[i + 2].type === "inline" && /^\^[A-Za-z0-9-]+$/.test(t[i + 2].content.trim())) t.splice(i + 1, 3);
  }
}

// --- a block id ending a paragraph (`… ^abc`) is an address, not text, as in Obsidian; a figure's line (an embed and
// its id, lib/equations.ts) gets its caption, "Figure 2. The gap closes", below the picture ----------------------------
function blockIds(state: StateCore): void {
  const t = state.tokens;
  for (let i = 0; i < t.length; i++) {
    if (t[i].type !== "inline" || t[i - 1]?.type !== "paragraph_open") continue;
    const kids = t[i].children ?? [], last = kids[kids.length - 1];
    const id = last?.type === "text" ? /[ \t]+\^([A-Za-z0-9-]+)[ \t]*$/.exec(last.content) : null;
    if (!id) continue;
    last.content = last.content.slice(0, id.index);
    const fig = FIGURE_LINE.exec(t[i].content.split("\n").pop() ?? "");
    const n = fig && (state.env as MdEnv).equations?.figures.get(fig[3]);
    if (!fig || !n) continue;
    const caption = figureCaption(fig[1]);
    const tok = new state.Token("html_block", "", 0);
    tok.content = `<p class="figure-caption" id="fig-${escAttr(fig[3])}"><b>Figure ${n}.</b>${caption ? ` ${escAttr(caption)}` : ""}</p>\n`;
    t.splice(i + 2, 0, tok); // after the paragraph's close
  }
}
const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const CALLOUT_RE = /^\[!([A-Za-z-]+)\]([+-]?)[ \t]*(.*)$/;
const TOC_LINE_RE = /^[ \t]*(?:\[\[_TOC_\]\]|\[TOC\])[ \t]*$/i;
const SEM_MAP: Record<string, [string, string, string]> = { "!": ["important", "Important", "▲"], "?": ["question", "Question", "?"], "*": ["idea", "Idea", "✦"], i: ["info", "Remember", "■"], TODO: ["todo", "To-do", "TODO"] };
const SEM_TEXT_RE = /(^|[\s(>—–-])(\[([!?*i])\]|\[TODO\]|TODO:(?=\s|$))(?=$|[\s.,;:!?)}\]])/g;

function semanticTags(state: StateCore): void {
  const mk = (type: string, content: string) => { const t = new state.Token(type, "", 0); t.content = content; return t; };
  for (const tok of state.tokens) {
    if (tok.type !== "inline" || !tok.children?.length) continue;
    let inLink = 0;
    const out: InstanceType<typeof state.Token>[] = [];
    for (const c of tok.children) {
      if (c.type === "link_open" || c.type === "link_close") { inLink = Math.max(0, inLink + (c.type === "link_open" ? 1 : -1)); out.push(c); continue; }
      if (inLink > 0 || c.type !== "text" || (!c.content.includes("[") && !c.content.includes("TODO:"))) { out.push(c); continue; }
      let last = 0;
      for (const m of c.content.matchAll(SEM_TEXT_RE)) {
        if (m[2].startsWith("TODO:") && m.index! > 0 && !/[\n;—–(]\s*$/.test(c.content.slice(0, m.index! + m[1].length))) continue;
        const tagAt = m.index! + m[1].length, [cls, title, glyph] = SEM_MAP[m[3] ?? "TODO"];
        if (tagAt > last) out.push(mk("text", c.content.slice(last, tagAt)));
        out.push(mk("html_inline", `<span class="k-sem-tag k-sem-${cls}" title="${title}">${glyph}</span>`));
        last = tagAt + m[2].length;
      }
      if (!last) out.push(c); else if (last < c.content.length) out.push(mk("text", c.content.slice(last)));
    }
    tok.children = out;
  }
}

function tocBlocks(state: StateCore): void {
  const t = state.tokens;
  if (!t.some((x, i) => x.type === "inline" && t[i - 1]?.type === "paragraph_open" && TOC_LINE_RE.test(x.content))) return;
  const heads: { lvl: number; id: string; label: string }[] = [];
  for (let i = 0; i < t.length; i++) {
    const lvl = t[i].type === "heading_open" ? Number(t[i].tag.slice(1)) : 0;
    if (lvl < 1 || lvl > 4) continue;
    const id = `toc-${heads.length + 1}`;
    t[i].attrSet("id", id); t[i].attrSet("data-eq-id", id);
    const label = (t[i + 1]?.content ?? "").replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1").replace(/<[^>]+>|[*_`~]|==/g, "").trim();
    if (label) heads.push({ lvl, id, label });
  }
  const minL = heads.length ? Math.min(...heads.map((h) => h.lvl)) : 1;
  const body = heads.length ? `<ul class="md-toc-list">${heads.map((h) => `<li class="md-toc-item md-toc-d${h.lvl - minL}"><a class="md-toc-link" href="#${h.id}" data-eqref="${h.id}">${esc(h.label)}</a></li>`).join("")}</ul>` : `<p class="md-toc-empty">No headings yet</p>`;
  const nav = `<nav class="md-toc" aria-label="Table of contents"><div class="md-toc-head">Contents</div>${body}</nav>\n`;
  for (let i = 0; i + 2 < t.length; i++) if (t[i].type === "paragraph_open" && t[i + 1].type === "inline" && TOC_LINE_RE.test(t[i + 1].content)) { const b = new state.Token("html_block", "", 0); b.content = nav; t.splice(i, 3, b); }
}
function callouts(state: StateCore): void {
  const toks = state.tokens;
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].type !== "blockquote_open") continue;
    const inline = toks[i + 2];
    if (toks[i + 1]?.type !== "paragraph_open" || inline?.type !== "inline") continue;
    const firstLine = inline.content.split("\n", 1)[0];
    const m = CALLOUT_RE.exec(firstLine);
    if (!m) continue;
    const kind = m[1].toLowerCase();
    const title = m[3] || kind.charAt(0).toUpperCase() + kind.slice(1);
    toks[i].attrJoin("class", `callout callout-${kind}`);
    toks[i].meta = { callout: kind, title, fold: m[2] }; // "-": folded, "+": open but foldable, "": plain (Obsidian)
    // drop the marker line from the paragraph; if it was the only line, the paragraph goes too
    const rest = inline.content.slice(firstLine.length + 1);
    if (rest.trim()) {
      inline.content = rest;
      const children = inline.children ?? [];
      const br = children.findIndex((c) => c.type === "softbreak" || c.type === "hardbreak");
      inline.children = br >= 0 ? children.slice(br + 1) : [];
    } else {
      toks.splice(i + 1, 3);
    }
  }
}

export interface MdEnv {
  /** directory of the note, for relative embeds */ dir?: string;
  /** the note's numbered equations (lib/equations.ts), filled by renderMarkdown */ equations?: Equations;
  /** extra equations from standalone \begin{align|equation} blocks and \tag{label} */ extraEquations?: Map<string, { num: string; line: number }>;
}
const dirOf = (env: unknown): string | undefined => (env as MdEnv | undefined)?.dir;

function resolveEqLabel(env: unknown, id: string): string | undefined {
  const e = env as MdEnv | undefined;
  const own = refOf(e?.equations, id);
  if (own) return own;
  const ext = e?.extraEquations?.get(id)?.num;
  return ext ? `(${ext})` : undefined;
}

function replaceEqrefsInTex(tex: string, env: unknown): { tex: string; firstId: string | null } {
  let firstId: string | null = null;
  const out = tex.replace(/\\eqref\{([^}]+)\}/g, (_m, rawId: string) => {
    const id = rawId.trim();
    if (!firstId && id) firstId = id;
    const label = resolveEqLabel(env, id) ?? `(${id})`;
    return `\\text{${label}}`;
  });
  return { tex: out, firstId };
}

function build() {
  const md = new MarkdownIt({
    // raw HTML as in Obsidian (<u>, <sup>, <img src="data:…">, <details>); sanitized in renderMarkdown
    html: true,
    linkify: true,
    typographer: false,
    // Obsidian's default ("Strict line breaks" off): a newline inside a paragraph shows; `[editor] strict_line_breaks`
    // turns it off (applied when the settings load, below)
    breaks: true,
    highlight: (code, lang, attrs) => {
      const html = highlightToHtml(code, lang);
      // the rest of the fence's first line (```pdf-marks ch 1.cbz) for a fence that reads it (lib/fences.ts `info`)
      const info = attrs?.trim() ? ` data-info="${esc(attrs.trim())}"` : "";
      const label = lang ? `<span class="code-lang"${info}>${esc(lang)}</span>` : "";
      const langToken = lang.trim().split(/\s+/)[0];
      const cls = langToken ? ` class="language-${esc(langToken)}"` : "";
      return `<pre class="hljs">${label}<code${cls}>${html ?? esc(code)}</code></pre>`;
    },
  });
  // indented code off, as in the editor (obsidian-syntax.js): tab-indented prose is text here
  md.disable("code");
  md.inline.ruler.before("escape", "eqref", eqrefInline);
  md.inline.ruler.after("escape", "math_inline", mathInline);
  md.block.ruler.after("blockquote", "math_block", mathBlockOf("$$", "$$"), { alt: ["paragraph", "reference", "blockquote", "list"] });
  md.block.ruler.after("math_block", "math_block_tex", mathBlockOf("\\[", "\\]"), { alt: ["paragraph", "reference", "blockquote", "list"] });
  md.block.ruler.after("math_block_tex", "math_block_env", mathEnvBlock, { alt: ["paragraph", "reference", "blockquote", "list"] });
  md.inline.ruler.before("link", "wikilink", wikilink);
  md.inline.ruler.before("emphasis", "mark", highlightMark);
  md.inline.ruler.push("hashtag", hashtag);
  md.core.ruler.push("task_lists", taskLists);
  md.core.ruler.push("callouts", callouts);
  md.core.ruler.push("semantic_tags", semanticTags);
  md.core.ruler.before("inline", "toc_blocks", tocBlocks);
  md.core.ruler.after("block", "equation_ids", equationIds);
  md.core.ruler.after("inline", "block_ids", blockIds);

  const r = md.renderer.rules;
  // an inline expression (docs/guides/EXPRESSIONS.md): its value is filled in by lib/expr.ts (hydrateExprs)
  const defaultCode = r.code_inline!;
  r.code_inline = (t, i, o, env, self) => {
    const expr = /^=\s*\S/.test(t[i].content) ? t[i].content.replace(/^=\s*/, "") : null;
    return expr === null ? defaultCode(t, i, o, env, self) : `<code class="expr expr-wait" data-expr="${esc(expr)}" title="= ${esc(expr)}">…</code>`;
  };
  const defaultFence = r.fence!;
  r.fence = (t, i, o, env, self) => {
    const info = t[i].info.trim();
    // a view block (docs/guides/MALLEABLE.md): drawn by lib/blocks.ts once mounted (hydrateBlocks)
    if (info === "view") return `<div class="view-block" data-src="${esc(t[i].content)}"><p class="view-loading">…</p></div>`;
    if (info === "columns" || /^columns\b/.test(info)) {
      const raw = t[i].content.split(/^\s*(?:---|===)\s*$/m);
      const cols = raw.length > 4 ? [...raw.slice(0, 3), raw.slice(3).join("\n\n---\n\n")] : raw;
      return `<div class="md-columns" style="--col-count:${cols.length}">${cols.map((c) => `<div class="md-col">${md.render(c.trim(), env)}</div>`).join("")}</div>\n`;
    }
    return defaultFence(t, i, o, env, self); // the Obsidian Ink blocks are a fence of their own (ink-fence.ts)
  };
  r.eqref = (t, i, _o, env) => {
    const id = t[i].content;
    const label = resolveEqLabel(env, id) ?? `(${id})`;
    return `<a class="internal-link eqref-link" data-href="#^${esc(id)}" data-eq="${esc(id)}" data-eqref="${esc(id)}" href="#">${esc(label)}</a>`;
  };
  r.math_inline = (t, i, _o, env) => {
    const { tex, firstId } = replaceEqrefsInTex(t[i].content, env);
    const rendered = mathToString(tex, false);
    const core = firstId
      ? `<a class="internal-link eqref-link" data-href="#^${esc(firstId)}" data-eq="${esc(firstId)}" data-eqref="${esc(firstId)}" href="#">${rendered}</a>`
      : rendered;
    return t[i].info ? `<span class="math-glue">${core}${md.utils.escapeHtml(t[i].info)}</span>` : core;
  };
  r.math_block = (t, i, _o, env) => {
    const raw = t[i].content;
    const lbl = /\\label\{([^}]+)\}/.exec(raw)?.[1]?.trim() ?? /\\tag\*?\{([^}]+)\}/.exec(raw)?.[1]?.trim();
    const n = (env as MdEnv).equations?.byTex.get(texKey(raw)) ?? (lbl ? (env as MdEnv).extraEquations?.get(lbl)?.num : undefined);
    const { tex } = replaceEqrefsInTex(numberedTex(raw, n && !/\\tag\*?\{/.test(raw) ? n : undefined), env);
    // KaTeX requires `aligned` / `gathered` rather than top-level `align` / `gather` when unnumbered too
    const compat = tex.replace(/\\(begin|end)\{(equation|align|gather|multline|eqnarray)(\*?)\}/g, (_m, be: string, name: string) =>
      name === "equation" || name === "multline" ? "" : `\\${be}{${name === "align" || name === "eqnarray" ? "aligned" : "gathered"}}`);
    const idAttr = lbl ? ` data-eq-id="${esc(lbl)}"` : "";
    return `<div class="math-display"${idAttr}>${mathToString(compat, true)}</div>\n`;
  };
  r.math_block_inline = (t, i, _o, env) => {
    const { tex } = replaceEqrefsInTex(t[i].content, env);
    return `<span class="math-display">${mathToString(tex, true)}</span>`;
  };
  r.wikilink = (t, i, _o, env) => {
    const { target, alias } = t[i].meta as { target: string; alias?: string };
    // a link to a numbered equation reads "(3)": this note's at once, another note's filled in by hydrate.ts
    const eq = alias ? null : equationTarget(target);
    const own = eq && !eq[0] ? refOf((env as MdEnv).equations, eq[1]) : undefined;
    const label = alias || own || target.split("#")[0].split("/").pop() || target;
    const unresolved = target.trim().startsWith("#") || resolveLink(target, dirOf(env) ?? "") ? "" : " is-unresolved"; // `#…`: this note
    return `<a class="internal-link${unresolved}" data-href="${esc(target)}"${eq ? ` data-eq="${esc(eq[1])}"` : ""} href="#">${esc(label)}</a>`;
  };
  r.wiki_embed = (t, i, _o, env) => {
    const { target, alias } = t[i].meta as { target: string; alias?: string };
    const path = target.split("#")[0].trim();
    if (IMAGE_RE.test(path)) {
      // `|600`, `|600x400` (Obsidian sizes) and `|center` (this vault's CSS snippet) after the target
      const opts = (alias ?? "").split("|").map((p) => p.trim());
      const width = opts.map((p) => /^(\d+)(?:x\d+)?$/.exec(p)?.[1]).find(Boolean);
      const cls = `embed-img${opts.includes("center") ? " is-centered" : ""}`;
      return `<img class="${cls}" data-src="${esc(resolveOrBeside(path, dirOf(env) ?? ""))}" alt="${esc(path)}"${width ? ` style="width:${width}px"` : ""}>`;
    }
    // a PDF and a note are embedded as Obsidian does, any other file by what is registered for it (a drawing,
    // a plugin's: lib/embed-registry.ts) or its own viewer (lib/embeds.ts mounts them all); the link chip is what
    // shows until then, and stays where the target is missing. `|600|center` travel as data-opts.
    const chip = `<a class="internal-link embed-chip" data-href="${esc(target)}" href="#">${esc(target)}</a>`;
    const attrs = `data-target="${esc(target.split("|")[0])}"${alias ? ` data-opts="${esc(alias)}"` : ""}`;
    return `<div class="${embedClass(path)}" ${attrs}>${chip}</div>`;
  };
  r.hashtag = (t, i) => `<span class="tag">#${esc(t[i].content)}</span>`;
  // local images get resolved + fetched with the API header by hydrate(); remote ones load as-is
  const defaultImage = r.image!;
  r.image = (t, i, o, env, self) => {
    const src = String(t[i].attrGet("src") ?? "");
    if (!/^(https?:|data:|blob:)/.test(src)) {
      t[i].attrSet("data-src", resolveOrBeside(src, dirOf(env) ?? "", false));
      t[i].attrSet("src", "");
    }
    return defaultImage(t, i, o, env, self);
  };
  const defaultBq = r.blockquote_open ?? ((t, i, o, _e, self) => self.renderToken(t, i, o));
  r.blockquote_open = (t, i, o, env, self) => {
    const meta = t[i].meta as { callout?: string; title?: string; fold?: string } | null;
    if (!meta?.callout) return defaultBq(t, i, o, env, self);
    const title = md.renderInline(meta.title ?? "");
    // a foldable callout is a <details>: its title the summary, folded unless "+" (as Obsidian draws `[!x]-`)
    if (meta.fold) return `<details class="callout callout-${esc(meta.callout)}"${meta.fold === "+" ? " open" : ""}><summary class="callout-title">${title}</summary><div class="callout-body">`;
    return `<div class="callout callout-${esc(meta.callout)}"><div class="callout-title">${title}</div><div class="callout-body">`;
  };
  const defaultBqClose = r.blockquote_close ?? ((t, i, o, _e, self) => self.renderToken(t, i, o));
  r.blockquote_close = (t, i, o, env, self) => {
    // find the matching open to know whether this closes a callout
    let depth = 0;
    for (let j = i - 1; j >= 0; j--) {
      if (t[j].type === "blockquote_close") depth++;
      else if (t[j].type === "blockquote_open") {
        if (depth === 0) {
          const meta = t[j].meta as { callout?: string; fold?: string } | null;
          if (!meta?.callout) return defaultBqClose(t, i, o, env, self);
          return meta.fold ? "</div></details>\n" : "</div></div>\n";
        }
        depth--;
      }
    }
    return defaultBqClose(t, i, o, env, self);
  };
  // tables get a scroll wrapper so a wide table never widens the pane
  r.table_open = () => `<div class="table-wrap"><table>\n`;
  r.table_close = () => `</table></div>\n`;
  return md;
}

export const md = build();
// registered before the caches below: they are cleared after the rule changed, never before
onSettings((c) => md.set({ breaks: !c.editor.strict_line_breaks }));

/** `<!-- … -->` comments are notes to the author (e.g. FOCUS.md's header): hide them, as Obsidian
 * does, without enabling raw HTML. Fenced/inline code keeps them verbatim. */
/** The note without its leading YAML frontmatter (cards like Today's FOCUS show the body only). */
export function stripFrontmatter(text: string): string {
  return text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n(---|\.\.\.)[ \t]*(\r?\n|$)/, "");
}

export function stripComments(text: string): string {
  return text.replace(/(^ {0,3}(`{3,}|~{3,})[^]*?^ {0,3}\2[`~]*[ \t]*$)|(`+)[^`\n]*?\3|<!--[^]*?-->/gm,
    (m, fence, _f, tick) => (fence || tick ? m : ""));
}

// Raw HTML is the note author's, but notes also arrive from the web: scripts, handlers and frames
// go (the page holds the API that runs commands). Local <img src> gets the same data-src treatment
// as markdown images, so hydrateImages() fetches it with the API header.
let purifyEnv: MdEnv = {};
// a worker that loads the chunk this module is in (Excalidraw's font subsetting) has no window: DOMPurify is then a stub
// without addHook, and calling it threw there — the worker failed and Excalidraw fell back to the main thread
if (DOMPurify.isSupported) DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName !== "IMG") return;
  const src = node.getAttribute("src") ?? "";
  if (src && !/^(https?:|data:|blob:)/.test(src)) {
    node.setAttribute("data-src", resolveOrBeside(src, purifyEnv.dir ?? "", false));
    node.setAttribute("src", "");
  }
});
// A video player written in a note (a clipped YouTube video is an http
// frame with the video): an <iframe> stays only when it is one of these players; any other frame is dropped
const PLAYERS = /^https:\/\/(www\.youtube-nocookie\.com\/embed\/|www\.youtube\.com\/embed\/|player\.vimeo\.com\/video\/)[\w-]+/;
DOMPurify.addHook("uponSanitizeElement", (node, data) => {
  if (data.tagName !== "iframe") return;
  const el = node as Element;
  if (!PLAYERS.test(el.getAttribute("src") ?? "")) { el.parentNode?.removeChild(el); return; }
  el.setAttribute("allow", "fullscreen; picture-in-picture; encrypted-media");
  el.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
  el.setAttribute("loading", "lazy");
});
const PURIFY = { ADD_ATTR: ["data-src", "data-href", "data-target", "data-eq", "data-eqref", "data-eq-id", "data-color", "data-bg", "open", "dir", "target", "allow", "allowfullscreen", "referrerpolicy", "loading"], ADD_TAGS: ["semantics", "annotation", "iframe"], FORBID_TAGS: ["style"] };

/** Sanitized HTML for a raw HTML fragment written in a note (the editor's inline `<img>`, `<br>`). */
export function sanitizeHtml(html: string, dir?: string): string {
  purifyEnv = { dir };
  try { return DOMPurify.sanitize(html, PURIFY) as string; } finally { purifyEnv = {}; }
}

/** One line of Markdown as sanitized inline HTML (a capture, a task's text): raw HTML in it goes through the same
 *  purifier as a note's, so a clipped page's frame or script never runs in a list. */
export function renderInlineMarkdown(text: string): string {
  return DOMPurify.sanitize(md.renderInline(text), PURIFY) as string;
}

export function renderMarkdown(text: string, env: MdEnv = {}): string {
  if (!env.equations && (text.includes("$$") || text.includes("^") || text.includes("\\begin{") || text.includes("\\eqref{") || text.includes("\\tag"))) {
    const equations = noteEquations(text);
    env = { ...env, equations, extraEquations: scanExtraEquations(text, equations.byId) };
  } else if (env.equations && !env.extraEquations && (text.includes("\\begin{") || text.includes("\\tag"))) {
    env = { ...env, extraEquations: scanExtraEquations(text, env.equations.byId) };
  }
  const html = md.render(stripComments(text), env as Parameters<typeof md.render>[1]);
  purifyEnv = env;
  try { return DOMPurify.sanitize(html, PURIFY) as string; } finally { purifyEnv = {}; }
}

// --- live-preview caches ------------------------------------------------------------------------
// The editor asks for every rendered block and every inline HTML fragment of the note on each keystroke; rendering and
// sanitizing them again each time cost ~55 ms a key on a long note (scripts/dev/profile-ui.mjs, 2026-10-16). Keyed by
// folder + source, the oldest dropped first; cleared on a vault change (resolved embed paths are baked into the HTML).
function memo(limit: number, make: (source: string, dir?: string) => string): (source: string, dir?: string) => string {
  const cache = new Map<string, string>();
  onVaultChange(() => cache.clear());
  onRendererArrived(() => cache.clear()); // math or a fence drawn plain before its renderer had loaded
  let strict: boolean | undefined; // the line-break rule its HTML was made with
  onSettings((c) => { if (c.editor.strict_line_breaks !== strict) { strict = c.editor.strict_line_breaks; cache.clear(); } });
  return (source, dir) => {
    const key = `${dir ?? ""}\u0000${source}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const html = make(source, dir);
    keepCapped(cache, key, html, limit);
    return html;
  };
}

/** HTML for a block the live-preview editor shows rendered (tables, fences, $$…$$, embeds). */
export const blockHtml: (source: string, dir?: string) => string | null = memo(300, (source, dir) => renderMarkdown(source, { dir }));
/** A raw HTML fragment written in a note (`<br>`, `<img>`, `<sup>`), sanitized, as the live-preview editor shows it. */
export const inlineHtml = memo(2000, sanitizeHtml);

/** The placeholder class an embedded file gets, which lib/embeds.ts mounts: a PDF's viewer, a note (or a link with no
 *  extension) as Obsidian embeds it, any other file by its own viewer, a player, or a card. The explorer's preview
 *  embeds the same way. */
export function embedClass(path: string): "pdf-embed" | "note-embed" | "file-embed" {
  if (/\.pdf$/i.test(path)) return "pdf-embed";
  if (!/\.[a-z0-9]{1,8}$/i.test(path) || /\.(md|markdown)$/i.test(path)) return "note-embed";
  return "file-embed";
}
