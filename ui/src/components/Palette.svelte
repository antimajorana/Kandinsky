<script lang="ts">
  import { errText } from "../lib/text";
  import { closable } from "../lib/back";
  import { holdFocus, trapTab } from "../lib/focus-return";
  import { allCommands, keysOf, loadKeymap } from "../lib/keymap.svelte";
  // Command palette / quick open / URL prompt / generic picker — one fuzzy list, keyboard-first.
  import { tick } from "svelte";
  import { api } from "../lib/api";
  import { suggestionsFor, titledNotes } from "../lib/titled-notes";
  import { rankNames } from "../lib/search-suggestions";
  import SearchPreview from "./SearchPreview.svelte";
  import { Newest } from "../lib/newest";
  import { palette, closePalette, pickChosen, captureText, type PickItem } from "../lib/palette.svelte";
  import { open, openPath, activeEditorId, lastEditorId, getDock } from "../lib/dock";
  import { recentFiles, recentCommands, rememberCommand } from "../lib/recent";
  import { createNote } from "../lib/notes-system";
  import { editors, searchRequest } from "../lib/registry";
  import { fuzzy, highlightMatch } from "../lib/fuzzy";
  import { chordLabel, keyText, superOf } from "../lib/keys";
  import { fileIcon, type IconName } from "../lib/panes";
  import { basename, dirOf, shownName } from "../lib/paths";
  import { folders, journalTitle, projectOf } from "../lib/research.svelte";
  import { toast } from "../lib/state.svelte";
  import { tabs, activate, type TabItem } from "../lib/tabs.svelte";
  import { context } from "../lib/context.svelte";
  import { listVault, resolveLink, resolveOrBeside } from "../lib/vault";
  import type { Backlink } from "../lib/types";
  import { complete } from "../lib/textarea-complete";
  import { captureHint } from "../lib/capture-hints.svelte";
  import Icon from "./Icon.svelte";
  import CaptureGuides from "./CaptureGuides.svelte";
  import { PROMPT } from "../lib/capture-guides";

  /** `beside`: what Ctrl+Enter does instead (a file opens next to the active tab, not over it). */
  interface Item { key: string; section: string; title: string; /** a file row's file */ path?: string; detail?: string; keys?: string; icon: IconName; score: number; hl: number[]; run: () => void | Promise<void>; beside?: () => void }

  // the text and the highlighted row are the palette's shared state (set by whoever opens it)
  const q = $derived(palette.q);
  const sel = $derived(palette.sel);
  let input = $state<HTMLInputElement>();
  let listEl = $state<HTMLDivElement>();
  // a chooser's choices: given as a list, or loaded — kept with the request they answer, so a new
  // chooser never shows the previous one's
  let loaded = $state.raw<{ req: unknown; list: PickItem[] } | null>(null);
  const picks = $derived.by<PickItem[]>(() => {
    const src = palette.pick?.items;
    return Array.isArray(src) ? src : loaded?.req === palette.pick ? loaded.list : [];
  });
  // a chooser whose choices follow the text (`PickRequest.search`): the newest answer, kept with its request
  let searched = $state.raw<{ req: unknown; list: PickItem[] } | null>(null);
  const pickSearches = new Newest(160);
  $effect(() => {
    const req = palette.open && palette.mode === "pick" ? palette.pick : null;
    const query = q.trim();
    if (!req?.search) { pickSearches.stop(); searched = null; return; }
    const ask = req.search;
    pickSearches.run(async (still) => {
      const list = await ask(query).catch((err) => { toast("Could not search", errText(err), "error"); return []; });
      if (still()) searched = { req, list };
    });
    return () => pickSearches.stop();
  });
  /** the text the search last finished for, found or failed: the capture row waits for it */
  let answered = $state("");
  let fileHits = $state<string[]>([]);
  let titles = $state.raw(new Map<string, string>());
  let suggestions = $state<string[]>([]);
  /** the text `fileHits` answers: "nothing matches" is only known once the search for it came back */
  let hitsFor = $state("");
  /** lines of notes holding the words typed: the bar is also the quick search ("In notes") */
  let lineHits = $state<{ path: string; line: number; text: string }[]>([]);
  let busy = $state(false);
  /** Enter typed before the search answered this query (it waits 110 ms, then the core), with nothing to choose yet:
   *  runs the first hit when it comes
   *  (never "Create note": what was about to be found is not made twice). Typing on forgets it. */
  let enterPending = $state<{ q: string; beside: boolean } | null>(null);
  $effect(() => {
    const p = enterPending;
    if (!p || (palette.open && p.q === q && answered !== p.q.trim())) return;
    enterPending = null;
    const first = items[0];
    if (palette.open && p.q === q && first && first.key !== "f:new") choose(first, p.beside);
  });

  const placeholder = $derived(
    palette.mode === "files" ? "Open file by name…" :
    palette.mode === "pick" ? palette.pick?.placeholder ?? "Pick one…" :
    palette.mode === "url" ? "URL to open in a web pane…" :
    palette.mode === "capture" ? PROMPT : "Search notes and commands…",
  );

  $effect(() => { if (palette.open) return closable(closePalette); }); // a phone's Back closes it (lib/back.ts)
  $effect(() => { if (palette.open) return holdFocus(); }); // closed, the focus goes back where it was

  const activeFilePath = $derived(context.active?.path || editors.get(activeEditorId() ?? lastEditorId() ?? "")?.path || "");
  let backlinkState = $state<{ forPath: string; links: Backlink[]; unlinked: Backlink[]; siblings: string[] }>({
    forPath: "", links: [], unlinked: [], siblings: [],
  });
  let backlinksBusy = $state(false);

  // per open: take the keyboard, refresh what is listed (no state is reset here — see palette.svelte.ts)
  $effect(() => {
    if (!palette.open) {
      moreScopes = false;
      backlinkState = { forPath: "", links: [], unlinked: [], siblings: [] };
      return;
    }
    const req = palette.mode === "pick" ? palette.pick : null;
    void tick().then(() => input?.focus());
    if (palette.mode === "all") {
      void loadKeymap().catch(() => {});
    }
    if (req && !Array.isArray(req.items)) req.items().then((list) => (loaded = { req, list }), (err) => toast("Could not list the choices", errText(err), "error"));
  });

  $effect(() => {
    if (!palette.open || palette.mode !== "all" || !q.trim().startsWith("~")) { backlinksBusy = false; return; }
    const target = activeFilePath;
    if (!target) { backlinkState = { forPath: "", links: [], unlinked: [], siblings: [] }; backlinksBusy = false; return; }
    if (backlinkState.forPath === target) return;
    let alive = true;
    backlinksBusy = true;
    const folder = dirOf(target);
    void Promise.all([
      api.backlinks(target).catch(() => ({ path: target, links: [] as Backlink[], unlinked: [] as Backlink[] })),
      listVault().catch(() => [] as string[]),
    ]).then(([b, all]) => {
      if (!alive) return;
      const seen = new Set([...b.links.map((l) => l.source), ...b.unlinked.map((u) => u.source), target]);
      const siblings = all
        .filter((p) => dirOf(p) === folder && !seen.has(p) && /\.(md|markdown|page|pdf|ipynb|wln)$/i.test(p))
        .sort((a, c) => a.localeCompare(c))
        .slice(0, 30);
      backlinkState = { forPath: target, links: b.links, unlinked: b.unlinked, siblings };
    }).finally(() => { if (alive) backlinksBusy = false; });
    return () => { alive = false; };
  });

  // "super e needs an easy capture mode as well": `+` first in the bar makes it a capture box; Backspace on
  // the empty box goes back to the commands
  $effect(() => {
    if (palette.open && palette.mode === "all" && palette.q.startsWith("+")) { palette.mode = "capture"; palette.q = palette.q.slice(1).trimStart(); }
    // VS Code's habit: `>`, `%`, `@`, or `~` first in the file finder (Ctrl+P) turns it into the full palette
    if (palette.open && palette.mode === "files" && /^[>%@~]/.test(palette.q)) palette.mode = "all";
  });
  const isPrefixQuery = (s: string) => /^[>#%@~]/.test(s);
  // Buttons and keyboard prefixes select exactly the same results. Keep the query when switching.
  const scopes = [
    { title: "All", key: "" }, { title: "Files", key: "files" }, { title: "Commands", key: ">" },
    { title: "Tabs", key: "%" }, { title: "Capture", key: "+" },
  ];
  const extraScopes = [
    { title: "Headings", key: "#" }, { title: "Links", key: "@" }, { title: "Backlinks", key: "~" },
  ];
  let moreScopes = $state(false);
  const searchable = $derived(["all", "files", "capture"].includes(palette.mode));
  const scope = $derived(palette.mode === "files" ? "files" : palette.mode === "capture" ? "+" :
    isPrefixQuery(q.trim()) ? q.trim()[0] : "");
  const terms = $derived(palette.mode === "all" ? q.trimStart().replace(/^[>#%@~]\s*/, "") : q);
  function filter(key: string) {
    const text = terms;
    enterPending = null;
    moreScopes = false;
    palette.mode = key === "files" ? "files" : key === "+" ? "capture" : "all";
    palette.q = palette.mode === "all" ? key + text : text;
    palette.sel = 0;
    void tick().then(() => { input?.focus(); input?.setSelectionRange(palette.q.length, palette.q.length); });
  }
  function searchWorkspace() {
    searchRequest.q = terms.trim();
    closePalette();
    open({ kind: "search" });
    window.dispatchEvent(new Event("kandinsky-search-replace"));
  }
  $effect(() => {
    if (!palette.open) return;
    void scope;
    void q;
    if (listEl) listEl.scrollTop = 0;
  });
  // the capture row's words (the core's), asked only while a capture row can show
  const captureHintNow = captureHint(() => (palette.open && (palette.mode === "capture" || palette.mode === "all") && !isPrefixQuery(q.trim()) ? q.trim() : ""));
  const captureWhat = () => captureHintNow.current.says;
  const captureNow = captureText;

  /** `tag:name` asks the core for a tag's notes, `key:value` for the notes with that property (search.rs
   *  `by_property`): its answer is the list, not something to match by name. The section says which. */
  const listedBy = (q: string): string | null => /^tag:/i.test(q.trim()) ? "Notes with this tag" : /^[\p{L}\p{N}_-]+:(?!\/\/)\S/u.test(q.trim()) ? "Notes with this property" : null;
  function filesFor(query: string) {
    if (hitsFor !== query) return [];
    if (suggestions.length) return fileItems(suggestions, "", "Similar filenames", true);
    return fileItems(fileHits, listedBy(query) ? "" : query, listedBy(query) ?? "Files", true);
  }

  // file search (server-side filename match), debounced
  const fileSearches = new Newest(110);
  $effect(() => {
    const query = q.trim();
    const mode = palette.mode;
    // Hide the previous query, including "Create note", until this one answers.
    hitsFor = answered = "";
    if (!palette.open || (mode !== "all" && mode !== "files") || !query || isPrefixQuery(query)) {
      fileSearches.stop(); fileHits = []; lineHits = []; titles = new Map(); suggestions = []; busy = false;
      return;
    }
    busy = true;
    fileSearches.run(async (still) => {
      try {
        const namesOnly = !listedBy(query) && (mode === "files" || query.length < 3);
        const [r, t] = await Promise.all([api.search(query, namesOnly ? { names: true } : {}), titledNotes(query)]);
        if (!still()) return;
        const ranked = rankNames(query, r.files, t, recentFiles());
        const similar = ranked.files.length || r.lines.length ? [] : await suggestionsFor(query, still);
        if (!still()) return;
        fileHits = ranked.files;
        titles = ranked.titles;
        lineHits = r.lines;
        suggestions = similar;
        hitsFor = query;
      }
      catch { if (still()) { fileHits = []; lineHits = []; titles = new Map(); suggestions = []; } }
      finally { if (still()) { busy = false; answered = query; } }
    });
    return () => fileSearches.stop();
  });

  function score<T>(items: T[], text: (t: T) => string, query: string): { item: T; score: number; hl: number[] }[] {
    const out: { item: T; score: number; hl: number[] }[] = [];
    for (const it of items) {
      const m = fuzzy(query, text(it));
      if (m) out.push({ item: it, score: m.score, hl: m.indices });
    }
    return query ? out.sort((a, b) => b.score - a.score) : out;
  }

  /** Where a command stands among the ones run lately; the rest after them, in their order (the sort is stable). */
  const ranAt = (ran: string[], id: string) => { const i = ran.indexOf(id); return i < 0 ? ran.length : i; };

  function fileItems(paths: string[], query: string, section: string, ranked = false): Item[] {
    // A server hit can match words in any order. Only filter local lists with
    // the subsequence matcher, otherwise "guide stars" loses "Stars guide".
    return (ranked ? paths.slice(0, 40) : paths)
      .map((p) => {
        const base = basename(p);
        const mb = fuzzy(query, base), mp = fuzzy(query, p);
        const s = Math.max(mb ? mb.score + 50 : -Infinity, mp ? mp.score : -Infinity);
        return { p, base, s: query ? s : 0, hl: mb?.indices ?? [] };
      })
      .filter((x) => ranked || x.s > -Infinity)
      .sort((a, b) => (query && !ranked ? b.s - a.s : 0))
      .slice(0, 40)
      .map(({ p, base, s, hl }) => {
        // Match the full filename, but lead with the title on narrow screens.
        const name = shownName(p);
        const alias = ranked && titles.get(p);
        const title = alias || (p.startsWith(folders[0]) && p.endsWith(".md") ? journalTitle(p) || name : name);
        const detail = alias ? name : title === name ? dirOf(p) :
          `${base.slice(0, 10)} ${base.slice(11, 19).replaceAll("-", ":")} · ${projectOf(p)}`;
        return {
          key: `f:${p}`, section, title, path: p, detail, icon: fileIcon(p), score: s,
          hl: title === name ? hl : fuzzy(query, title)?.indices ?? [],
          run: () => openPath(p), beside: () => openPath(p, undefined, { beside: true }),
        };
      });
  }

  const items = $derived.by<Item[]>(() => {
    const query = q.trim();
    switch (palette.mode) {
      case "capture":
        return query ? [{ key: "cap", section: "", title: `Capture “${query}”`, detail: captureWhat(), icon: "plus", score: 0, hl: [], run: () => captureNow(query) }] : [];
      case "url": {
        if (!query) return [];
        const url = /^[a-z]+:\/\//i.test(query) ? query : `http://${query}`;
        return [{ key: "url", section: "", title: `Open ${url}`, icon: "globe", score: 0, hl: [], run: () => { open({ kind: "web", url }); } }];
      }
      case "pick": {
        const req = palette.pick;
        if (!req) return [];
        const ranked: Item[] = score(picks, (p) => p.title, query).map(({ item: p, score: s, hl }) => ({
          // keyed by value and title: two rows with the same value (a caller's "do nothing" rows) must
          // not break the list (duplicate keys make Svelte throw, and the palette then shows stale state)
          key: `p:${p.value}:${p.title}`, section: p.section ?? "", title: p.title, detail: p.detail, icon: p.icon ?? req.icon ?? "command", score: s, hl,
          run: () => req.onpick(p.value, false),
        }));
        if (searched?.req === req) {
          const listed = new Set(ranked.map((r) => r.key));
          for (const [i, p] of searched.list.entries()) {
            const key = `p:${p.value}:${p.title}`;
            if (!listed.has(key)) ranked.push({ key, section: p.section ?? "", title: p.title, detail: p.detail, icon: p.icon ?? req.icon ?? "command", score: -2 - i, hl: [], run: () => req.onpick(p.value, false) });
          }
        }
        const exact = picks.some((p) => p.title.toLowerCase() === query.toLowerCase() || p.value === query);
        const offer = req.typed && query && !exact ? req.typed(query) : null;
        if (offer) ranked.push({ key: "p:new", section: req.typedAs?.section ?? "New", title: offer, icon: req.typedAs?.icon ?? "plus", score: -1, hl: [], run: () => req.onpick(query, true) });
        return ranked;
      }
      case "files": {
        if (!query) return fileItems(recentFiles(), "", "Recent");
        const found = filesFor(query);
        // no file is called that: offer to make the note (Obsidian's quick switcher) — once the search
        // has answered, so Enter typed early never creates what was about to be found
        const called = (f: Item) => !!f.path && [basename(f.path), shownName(f.path)].some((n) => n.toLowerCase() === query.toLowerCase());
        const create: Item[] = hitsFor !== query || found.some(called) || /[\\/]/.test(query) ? [] : [{ key: "f:new", section: "New", title: `Create note “${query}”`, icon: "plus", score: -1, hl: [], run: () => createNote(query) }];
        return [...found, ...create];
      }
      case "all": {
        if (query.startsWith("#")) return headingItems(query.slice(1).trim());
        if (query.startsWith("%")) return openTabItems(query.slice(1).trim());
        if (query.startsWith("@")) return atItems(query.slice(1).trim());
        if (query.startsWith("~")) return backlinkItems(query.slice(1).trim());
        // Old command searches still find the same Inbox, without a second command in the list.
        const cq = (query.startsWith(">") ? query.slice(1).trim() : query).replace(/^captures:\s*triage$/i, "Inbox for captures");
        // the palette's own command is no use from inside it; with nothing typed, the ones run lately lead
        const ran = cq ? [] : recentCommands();
        const suggested = ["ui.note.new", "ui.research", "ui.capture", "ui.customizeSidebar"];
        const order = query ? ran : [...ran, ...suggested];
        // Keep old shortcuts and searchable names. Show the best matching command once per destination.
        const seen = new Set<string>();
        const cmds = score(allCommands().filter(c => c.id !== "ui.palette" && c.id !== "ui.quickSwitcher" && (query || order.includes(c.id))), (c) => c.title, cq)
          .sort((a, b) => ranAt(order, a.item.id) - ranAt(order, b.item.id))
          .filter(({ item }) => {
            const id = item.id === "ui.libraries" ? "ui.library" : item.id === "ui.daybook" ? "ui.research" : item.id;
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
          })
          .slice(0, query.startsWith(">") ? undefined : query ? 12 : 6)
          .map(({ item: c, score: s, hl }) => ({ key: `c:${c.id}`, section: ran.includes(c.id) ? "Recent commands" : query ? "Commands" : "Quick actions",
            title: query || ran.includes(c.id) ? c.title : c.label ?? c.title, detail: c.description ?? (c.source === "script" ? "script" : undefined),
            keys: c.keys, icon: typeof c.icon === "function" ? c.icon() : c.icon ?? ("command" as IconName), score: s, hl, run: c.run }));
        if (query.startsWith(">")) return cmds;
        const files = query ? filesFor(query) : fileItems(recentFiles().slice(0, 4), "", "Recent files");
        const heads = query ? headingItems(query).slice(0, 5) : [];
        // the text of notes, after names: three letters at least, a few lines (the Search pane has them all)
        const lines: Item[] = query.length >= 3 && hitsFor === query
          ? lineHits.slice(0, 8).map((h): Item => ({
              key: `l:${h.path}:${h.line}`, section: "In notes", title: h.text.trim().slice(0, 140), detail: `${shownName(h.path)}:${h.line}`, icon: "search", score: 0, hl: [],
              run: () => { openPath(h.path, h.line); }, beside: () => { openPath(h.path, h.line, { beside: true }); },
            }))
          : [];
        // and what was typed can always be captured from here (Super+E: commands, files, notes' text, capture) — once the
        // search has answered: before, the capture row was the only one, and an Enter typed early wrote a file's name
        // into today's log instead of opening the file
        const capture: Item[] = query && !isPrefixQuery(query) && answered === query ? [{
          key: "cap", section: "Capture", title: `Capture “${query}”`, detail: `${captureWhat()} — or press ${keysOf("ui.palette") ?? keyText("Super+E")} again`, icon: "plus", score: -2, hl: [],
          run: () => captureNow(query),
        }] : [];
        return query ? [...cmds.slice(0, 8), ...heads, ...files, ...lines, ...capture] : [...files, ...cmds];
      }
    }
  });

  function headingItems(query: string, section = "Headings in this file"): Item[] {
    const id = activeEditorId() ?? lastEditorId();
    const h = id ? editors.get(id) : undefined;
    if (!h || !id) return [];
    return score(h.headings(), (x) => x.text, query).map(({ item, score: s, hl }) => ({
      key: `h:${item.line}`, section, title: item.text, detail: "#".repeat(item.level), icon: "file-text" as IconName, score: s, hl,
      run: () => { getDock()?.getPanel(id)?.api.setActive(); h.gotoLine(item.line); },
    }));
  }

  function openTabItems(pq: string): Item[] {
    const mainGroups = tabs.groups.filter((g) => g.zone === "main");
    const sideGroups = tabs.groups.filter((g) => g.zone === "side");
    const bottomGroups = tabs.groups.filter((g) => g.zone === "bottom");
    const seen = new Set<string>();
    const raw: { tab: TabItem; section: string }[] = [];
    const push = (t: TabItem, section: string) => { if (!seen.has(t.id)) { seen.add(t.id); raw.push({ tab: t, section }); } };
    for (const t of tabs.apps) push(t, "Main panes");
    mainGroups.forEach((g, gi) => {
      const sec = mainGroups.length > 1 ? `Split ${gi + 1}` : "Main panes";
      for (const t of g.tabs) push(t, sec);
    });
    for (const g of sideGroups) for (const t of g.tabs) push(t, "Side panels");
    for (const g of bottomGroups) for (const t of g.tabs) push(t, "Bottom sessions");

    const out: Item[] = [];
    for (const { tab: t, section } of raw) {
      const mt = fuzzy(pq, t.title);
      const mp = pq ? fuzzy(pq, `${t.title} ${t.tip} ${section}`) : mt;
      if (pq && !mt && !mp) continue;
      const s = mt ? mt.score + 40 : (mp?.score ?? 0);
      const tipText = t.tip && t.tip !== t.title ? t.tip : (t.path ?? "");
      const detail = [tipText, t.active ? "(active)" : ""].filter(Boolean).join(" ");
      out.push({
        key: `tab:${t.id}`,
        section,
        title: t.title,
        path: t.path,
        detail: detail || undefined,
        icon: t.icon,
        score: s,
        hl: mt?.indices ?? [],
        run: () => activate(t.id),
        ...(t.path ? { beside: () => openPath(t.path!, undefined, { beside: true }) } : {}),
      });
    }
    return pq ? out.sort((a, b) => b.score - a.score) : out;
  }

  function atItems(aq: string): Item[] {
    const heads = headingItems(aq, "Headings & symbols");

    const edId = activeEditorId() ?? lastEditorId();
    const ed = edId ? editors.get(edId) : undefined;
    const linkOut: Item[] = [];
    if (ed) {
      const text = ed.snapshot().text;
      const fromDir = dirOf(ed.path);
      const seen = new Set<string>();
      const re = /(?<!!)\[\[([^\]\n]+)\]\]/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        const [lhs, alias] = m[1].split("|");
        const [rawTarget, rawAnchor] = lhs.split("#");
        const target = rawTarget.trim();
        if (!target) continue;
        const anchor = rawAnchor?.trim() || undefined;
        const dedup = `${target.toLowerCase()}#${anchor ?? ""}`;
        if (seen.has(dedup)) continue;
        seen.add(dedup);
        const found = resolveLink(target, fromDir);
        const resolved = found ?? resolveOrBeside(target, fromDir);
        const label = alias?.trim() || target;
        const mt = fuzzy(aq, label);
        const mp = aq ? fuzzy(aq, `${label} ${resolved}`) : mt;
        if (aq && !mt && !mp) continue;
        const sc = mt ? mt.score + 25 : (mp?.score ?? 0);
        const detail = [resolved, anchor ? `#${anchor}` : "", found !== null ? "" : "(unresolved)"].filter(Boolean).join(" ");
        linkOut.push({
          key: `lnk:${resolved}#${anchor ?? ""}`,
          section: "Links in this note",
          title: label,
          path: resolved,
          detail,
          icon: found !== null ? fileIcon(resolved) : ("link" as IconName),
          score: sc,
          hl: mt?.indices ?? [],
          run: () => openPath(resolved, undefined, anchor ? { anchor } : {}),
          beside: () => openPath(resolved, undefined, { beside: true, ...(anchor ? { anchor } : {}) }),
        });
      }
      if (aq) linkOut.sort((a, b) => b.score - a.score);
    }

    return [...heads, ...linkOut];
  }

  function backlinkItems(bq: string): Item[] {
    if (!activeFilePath) return [];
    const grouped = new Map<string, Backlink[]>();
    for (const l of backlinkState.links) grouped.set(l.source, [...(grouped.get(l.source) ?? []), l]);

    const linkedOut: Item[] = [];
    for (const [src, ls] of grouped) {
      const first = ls[0];
      const title = shownName(src);
      const mt = fuzzy(bq, title);
      const mc = bq ? fuzzy(bq, `${title} ${src} ${first.context}`) : mt;
      if (bq && !mt && !mc) continue;
      const sc = mt ? mt.score + 40 : (mc?.score ?? 0);
      const snippet = first.context.trim().slice(0, 90);
      const detail = [ls.length > 1 ? `${ls.length} links · L${first.line}` : `L${first.line}`, first.relation ? `(${first.relation})` : "", snippet].filter(Boolean).join(" · ");
      linkedOut.push({
        key: `bl:${src}`,
        section: "Backlinks",
        title,
        path: src,
        detail,
        icon: fileIcon(src),
        score: sc,
        hl: mt?.indices ?? [],
        run: () => openPath(src, first.line),
        beside: () => openPath(src, first.line, { beside: true }),
      });
    }
    if (bq) linkedOut.sort((a, b) => b.score - a.score);

    const unlinkedSeen = new Set<string>();
    const unlinkedOut: Item[] = [];
    for (const u of backlinkState.unlinked) {
      if (unlinkedSeen.has(u.source)) continue;
      unlinkedSeen.add(u.source);
      const title = shownName(u.source);
      const mt = fuzzy(bq, title);
      const mc = bq ? fuzzy(bq, `${title} ${u.source} ${u.context}`) : mt;
      if (bq && !mt && !mc) continue;
      const sc = mt ? mt.score + 20 : (mc?.score ?? 0);
      unlinkedOut.push({
        key: `ubl:${u.source}`,
        section: "Unlinked mentions",
        title,
        path: u.source,
        detail: `L${u.line} · ${u.context.trim().slice(0, 90)}`,
        icon: fileIcon(u.source),
        score: sc,
        hl: mt?.indices ?? [],
        run: () => openPath(u.source, u.line),
        beside: () => openPath(u.source, u.line, { beside: true }),
      });
    }
    if (bq) unlinkedOut.sort((a, b) => b.score - a.score);

    const folder = dirOf(activeFilePath);
    const siblingOut = fileItems(backlinkState.siblings, bq, "Related in folder").map((it) => ({
      ...it,
      key: `sib:${it.path}`,
      detail: folder || "Vault root",
    }));

    return [...linkedOut, ...unlinkedOut, ...siblingOut];
  }

  const anyBusy = $derived(busy || backlinksBusy);
  const fieldIcon = $derived.by((): IconName => {
    if (palette.mode === "pick") return palette.pick?.icon ?? "command";
    if (palette.mode === "url") return "globe";
    if (palette.mode === "files") return "file";
    if (palette.mode === "capture") return "plus";
    const qt = q.trim();
    if (qt.startsWith("%")) return "pages";
    if (qt.startsWith("@")) return "link";
    if (qt.startsWith("~")) return "link";
    if (qt.startsWith("#")) return "hash";
    return qt.startsWith(">") ? "command" : "search";
  });
  const modeTag = $derived.by(() => {
    if (palette.mode === "files") return "Files";
    if (palette.mode === "pick") return palette.pick?.tag ?? "Pick";
    if (palette.mode === "capture") return "Capture";
    if (palette.mode === "url") return "Web";
    const qt = q.trim();
    if (qt.startsWith("%")) return "Open panes";
    if (qt.startsWith("@")) return "@Links & headings";
    if (qt.startsWith("~")) return "Backlinks";
    if (qt.startsWith("#")) return "Headings";
    return "Commands";
  });

  $effect(() => { void items.length; if (sel >= items.length) palette.sel = Math.max(0, items.length - 1); });

  function choose(it: Item | undefined, beside = false) {
    if (!it) return;
    if (it.key.startsWith("c:")) { api.usage({ kind: "command", id: it.key.slice(2) }); rememberCommand(it.key.slice(2)); }
    if (palette.mode === "pick") pickChosen();
    closePalette();
    void (beside && it.beside ? it.beside() : it.run());
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) { e.preventDefault(); palette.sel = (sel + 1) % Math.max(1, items.length); scroll(); }
    else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p" && palette.mode !== "files")) { e.preventDefault(); palette.sel = (sel - 1 + items.length) % Math.max(1, items.length); scroll(); }
    else if (e.key === "Enter") { e.preventDefault(); if (!items[sel] && q.trim() && !isPrefixQuery(q.trim()) && answered !== q.trim()) enterPending = { q, beside: e.ctrlKey || superOf(e) }; else choose(items[sel], e.ctrlKey || superOf(e)); }
    else if (e.key === "Escape") { e.preventDefault(); closePalette(); }
    else if (e.key === "Backspace" && palette.mode === "capture" && !palette.q) { e.preventDefault(); palette.mode = "all"; }
  }
  function framekeys(e: KeyboardEvent & { currentTarget: HTMLElement }) {
    if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); closePalette(); }
    else trapTab(e, e.currentTarget);
  }
  function scroll() { void tick().then(() => listEl?.querySelector(".item.sel")?.scrollIntoView({ block: "nearest" })); }
</script>

{#if palette.open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="scrim" onclick={closePalette}>
    <!-- Tab walks the box and its rows, never out to the page behind the scrim; Esc closes from a row as from the box -->
    <div class="palette" role="dialog" aria-modal="true" tabindex="-1" aria-label="Command palette" onclick={(e) => e.stopPropagation()} onkeydown={framekeys} data-testid="palette">
      <div class="field">
        <Icon name={fieldIcon} size={16} />
        <input bind:this={input} bind:value={palette.q} oninput={() => { palette.sel = 0; }} {onkeydown} {placeholder} spellcheck="false" autocomplete="off" aria-label={placeholder}
          use:complete={{ when: () => palette.mode === "capture" }} />
        {#if anyBusy}<span class="spin"></span>{/if}
        <span class="mode-tag" class:sr-only={searchable && scope !== "+"}>{modeTag}</span>
        <button class="dismiss" aria-label="Close palette" onclick={closePalette}><Icon name="close" size={16}/></button>
      </div>
      {#if searchable}
        {@const extra = extraScopes.find(option => option.key === scope)}
        <div role="group" aria-label="Search in">
          <div class="scopes">
            {#each scopes as option}
              <button type="button" aria-pressed={scope === option.key} title={option.key.length === 1 ? option.title + " · " + option.key : option.title}
                onclick={() => filter(option.key)}>{option.title}</button>
            {/each}
            <button type="button" class="more-scopes" class:selected={extra && !moreScopes} aria-expanded={moreScopes}
              onclick={() => moreScopes = !moreScopes}>{moreScopes ? "Less" : extra?.title ?? "More"} <Icon name="chevron-down" size={11}/></button>
          </div>
          {#if moreScopes}
            <div class="scopes">
              {#each extraScopes as option}
                <button type="button" aria-pressed={scope === option.key} title={option.title + " · " + option.key} onclick={() => filter(option.key)}>{option.title}</button>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
      <div class="list" bind:this={listEl}>
        {#each items as it, i (it.key)}
          {#if i === 0 || items[i - 1].section !== it.section}
            {#if it.section}<div class="section">{it.section}</div>{/if}
          {/if}
          <button class="item" class:sel={i === sel} onclick={() => choose(it)} onfocus={() => palette.sel = i} onmousemove={(e) => { if (e.movementX || e.movementY) palette.sel = i; }} data-testid="palette-item" data-path={it.path} title={it.path}>
            <span class="ico"><Icon name={it.icon} size={15} /></span>
            <span class="title">{@html highlightMatch(it.title, it.hl)}</span>
            {#if it.detail}<span class="detail">{it.detail}</span>{/if}
            {#if it.keys}<span class="kbd-group keys-only">{#each chordLabel(it.keys) as k}<kbd>{k}</kbd>{/each}</span>{/if}
          </button>
        {:else}
          <!-- a chooser that takes typed text and has nothing to offer for it yet (a rename to the same name) asks again -->
          <div class="none">{palette.mode === "pick" && palette.pick?.typed ? palette.pick.placeholder : q.trim() ? (anyBusy ? "Searching…" : q.trim().startsWith("~") && !activeFilePath ? "Open a note first to inspect its backlinks" : "No matches") : palette.mode === "url" ? "Type an address" : "Start typing"}</div>
        {/each}
      </div>
      {#if q.trim() && items[sel]?.path && items[sel].key.startsWith("f:")}
        <SearchPreview path={items[sel].path!} />
      {/if}
      <div class="foot">
        {#if items[sel]?.beside}<span class="keys-only"><kbd>Ctrl</kbd><kbd>Enter</kbd> open beside</span>{/if}
        {#if palette.mode === "all" || palette.mode === "files"}
          <button class="search-all" onclick={searchWorkspace}><Icon name="search" size={13}/>Search in workspace</button>
        {/if}
        {#if palette.mode === "capture"}<span class="faint">{#if !q.trim()}<CaptureGuides box={input} /> · {/if}<kbd>⌫</kbd> back to commands</span>{/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .scrim { position: fixed; inset: 0; z-index: 1000; background: var(--scrim); display: flex; justify-content: center; align-items: flex-start; padding-top: 12vh; animation: fade-in .1s ease-out; }
  .palette { width: min(690px, calc(100vw - 32px)); background: var(--bg-elev); border: 1px solid var(--border-strong); border-radius: var(--radius-xl);
    box-shadow: var(--shadow-pop); overflow: hidden; display: flex; flex-direction: column; max-height: 64vh; animation: pop-in .14s cubic-bezier(.2, .9, .3, 1.2); }
  .field { display: flex; align-items: center; gap: 10px; padding: 0 14px 0 20px; height: 58px; border-bottom: 1px solid var(--border); color: var(--text-faint); flex: none; }
  .field input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--journal-ink); font: 500 calc(20px * var(--ui-scale, 1))/1.3 var(--journal-serif); letter-spacing: -.015em; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .dismiss { width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--radius); color: var(--text-muted); }
  .dismiss:hover, .scopes button:hover { color: var(--heading); background: var(--bg-hover); }
  .scopes { display: flex; padding: 0 12px; gap: 4px; background: var(--card-bg); overflow: auto; scrollbar-width: thin; flex: none; border-bottom: 1px solid var(--border); }
  .scopes button { color: var(--text-muted); padding: 8px 10px; font-size: calc(12.5px * var(--ui-scale, 1)); border-bottom: 2px solid transparent; }
  .more-scopes { display: flex; gap: 3px; align-items: center; }
  .more-scopes[aria-expanded=true] :global(svg) { transform: rotate(180deg); }
  .scopes button[aria-pressed=true], .more-scopes.selected { color: var(--accent-strong); border-color: currentColor; font-weight: 600; }
  .search-all { display: inline-flex; gap: 6px; align-items: center; margin-left: auto; color: var(--accent-strong); padding: 2px; }
  .search-all:hover { text-decoration: underline; }
  .field input::placeholder { color: var(--text-faint); }
  .mode-tag { font-size: calc(11px * var(--ui-scale, 1)); color: var(--text-faint); border: 1px solid var(--border); border-radius: 99px; padding: 1px 8px; }
  .list { overflow-y: auto; padding: 8px; flex: 1; min-height: 0; }
  .section { font-size: calc(12px * var(--ui-scale, 1)); font-weight: 550; color: var(--text-muted); padding: 10px 12px 6px; }
  .item { display: flex; align-items: center; gap: 10px; width: 100%; height: 36px; padding: 0 10px; border-radius: var(--radius); text-align: left; color: var(--text); font-size: calc(13.5px * var(--ui-scale, 1)); }
  /* a phone (lib/phone.svelte.ts): rows a finger can hit, the box near the top so the keyboard leaves room */
  :global(html.phone) .scrim { padding-top: 8px; }
  :global(html.phone) .item { min-height: 46px; }
  :global(html.phone) .palette { width: calc(100vw - 16px); max-height: calc(100vh - var(--keyboard, 0px) - 24px); }
  :global(html.phone) .field input { font-size: 16px; }
  :global(html.phone) .scopes { scrollbar-width: none; padding: 0 6px; }
  :global(html.phone) .scopes button { min-height: 40px; padding: 10px 5px; white-space: nowrap; font-size: 12px; box-sizing: border-box; }
  :global(html.phone) .keys-only { display: none; }
  :global(html.phone) .foot { padding: 0 14px; }
  :global(html.phone) .search-all { min-height: 44px; }
  :global(html.phone) .dismiss { width: 40px; height: 40px; }
  .item.sel { background: var(--bg-active); color: var(--heading); }
  .item.sel .ico { color: var(--accent); }
  .ico { color: var(--text-faint); display: inline-flex; }
  /* a title takes the row; beside a detail it keeps 60% of it (on a phone all it needs: the detail goes first) */
  .title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 0 1 auto; min-width: 0; }
  .title:has(+ .detail) { flex: none; max-width: 60%; }
  :global(html.phone) .title:has(+ .detail) { flex: 0 1 auto; max-width: none; }
  .title :global(mark) { background: none; color: var(--accent-strong); font-weight: 600; }
  .detail { color: var(--text-faint); font-size: calc(12px * var(--ui-scale, 1)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; min-width: 0; }
  .item .kbd-group { margin-left: auto; flex: none; }
  .none { padding: 18px 12px; color: var(--text-faint); font-size: calc(13px * var(--ui-scale, 1)); text-align: center; }
  .foot { display: flex; align-items: center; gap: 12px; padding: 8px 14px; border-top: 1px solid var(--border); font-size: calc(11.5px * var(--ui-scale, 1)); color: var(--text-muted); flex: none; flex-wrap: wrap; }
  .foot .faint { margin-left: auto; }
  .spin { width: 12px; height: 12px; border: 1.5px solid var(--text-faint); border-top-color: transparent; border-radius: 50%; animation: spin .7s linear infinite; }
</style>
