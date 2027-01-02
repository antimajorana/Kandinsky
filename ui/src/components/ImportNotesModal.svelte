<script lang="ts">
  import { tick } from "svelte";
  // Notion-style × Bauhaus Import Notes modal: Notion (.zip / folder), NoteCraft (_node.toml), OneNote (.one / HTML / MD).
  import Dialog from "./Dialog.svelte";
  import { download } from "../lib/research.svelte";
  import Icon from "./Icon.svelte";
  import { api } from "../lib/api";
  import { openPath } from "../lib/dock";
  import type { IconName } from "../lib/panes";
  import { settings } from "../lib/settings.svelte";
  import { toast } from "../lib/state.svelte";
  import { errReason } from "../lib/text";
  import { importNotesModal, closeImportModal } from "../lib/import-modal.svelte";
  import type { ImportFormat } from "../lib/gen/ImportFormat";
  import type { ImportReport } from "../lib/gen/ImportReport";
  import type { ImportBundleFile } from "../lib/gen/ImportBundleFile";

  let { onclose }: { onclose?: () => void } = $props();

  const devMode = $derived(Boolean(settings.config?.developer_mode));
  const attachFolder = $derived(settings.config?.editor.attachment_folder || "attachments");

  const FORMAT_CARDS: readonly { id: ImportFormat; title: string; desc: string; icon: IconName }[] = [
    { id: "auto", title: "Auto-detect", desc: "Detect Obsidian, Notion, NoteCraft or OneNote", icon: "move-in" },
    { id: "obsidian", icon: "folder", title: "Obsidian vault", desc: "Keep folders, notes, attachments, Bases and canvases. Use Open a folder to work in place." },
    { id: "notion", title: "Notion Export", desc: ".zip or folder of .md pages + .csv databases", icon: "table" },
    { id: "notecraft", title: "NoteCraft", desc: "_node.toml notebook folder or .zip archive", icon: "notes" },
    { id: "onenote", title: "OneNote", desc: ".one section file, HTML, or Markdown export", icon: "file-text" },
  ];

  const visibleFormatCards = $derived(
    devMode
      ? FORMAT_CARDS
      : FORMAT_CARDS.filter((c) => c.id !== "notecraft").map((c) =>
          c.id === "auto" ? { ...c, desc: "Detect Notion, Obsidian, Markdown, or OneNote automatically" } : c,
        ),
  );

  let format = $state<ImportFormat>("auto");
  let targetDir = $state("Imported");
  let localPath = $state("");
  let dragOver = $state(false);
  let busy = $state(false);
  let busyLabel = $state("");
  let errorMsg = $state("");
  let report = $state<ImportReport | null>(null);
  let wasOpen = false;
  type Selection = { kind: "file" | "folder"; files: File[] } | { kind: "local"; path: string };
  let pending = $state.raw<Selection | null>(null);
  const relativePath = (file: File) => (file.webkitRelativePath || file.name).replace(/\\/g, "/");
  // Detect the vault before removing its private settings. Never read or
  // upload the contents of workspace configuration folders in a folder pick.
  const bundle = $derived.by(() => {
    const files = pending?.kind === "folder" ? pending.files : [];
    const obsidian = format === "obsidian" || (format === "auto" &&
      files.some(f => /(^|\/)\.obsidian\/|\.(base|canvas|excalidraw)$/i.test(relativePath(f))));
    const excluded = obsidian ? /(^|\/)\./ : /(^|\/)\.(obsidian|git|kandinsky|atlas|trash)(\/|$)/i;
    const included = files.filter(f => !excluded.test(relativePath(f)));
    return { included, skipped: files.length - included.length, source: obsidian ? "obsidian" as const : format };
  });
  let review = $state<HTMLDivElement>();
  let results = $state<HTMLElement>();
  let visibleWarnings = $state(10);
  async function prepare(selection: Selection) {
    if (busy) return;
    pending = selection;
    report = null;
    errorMsg = "";
    await tick();
    review?.focus();
  }
  function confirmImport() {
    if (busy || !pending) return;
    if (pending.kind === "local") void runLocalPathImport();
    else if (pending.kind === "file") void runArchiveImport(pending.files[0]);
    else void runBundleImport(bundle.included, bundle.source);
  }

  function webkitDir(node: HTMLInputElement): void {
    node.setAttribute("webkitdirectory", "");
    (node as HTMLInputElement & { webkitdirectory?: boolean }).webkitdirectory = true;
  }

  function bytesToBase64(bytes: Uint8Array): string {
    const chunks: string[] = [];
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)));
    }
    return btoa(chunks.join(""));
  }

  function resultTitle(res: ImportReport): string {
    if (res.warnings.length) return "Import needs review";
    return res.created_paths.length ? "Import complete" : "No new files";
  }

  function finishImport(res: ImportReport): void {
    pending = null;
    report = res;
    visibleWarnings = 10;
    const count = res.created_paths.length;
    const summary = `${count} new ${count === 1 ? "file" : "files"} in ${res.target_dir || "the vault root"}`;
    toast(resultTitle(res), summary, count && !res.warnings.length ? "success" : "info");
    void tick().then(() => results?.focus());
  }

  async function runArchiveImport(file: File): Promise<void> {
    if (busy) return;
    busy = true;
    busyLabel = `Importing ${file.name}…`;
    errorMsg = "";
    report = null;
    try {
      const res = await api.importArchive(file, {
        format,
        target_dir: targetDir.trim(),
        filename: file.name,
      });
      finishImport(res);
    } catch (err) {
      errorMsg = errReason(err);
    } finally {
      busy = false;
      busyLabel = "";
    }
  }

  async function runBundleImport(fileList: File[], source: ImportFormat): Promise<void> {
    if (busy || fileList.length === 0) return;
    busy = true;
    busyLabel = `Reading ${fileList.length} file${fileList.length === 1 ? "" : "s"}…`;
    errorMsg = "";
    report = null;
    try {
      const files: ImportBundleFile[] = [];
      for (const f of fileList) {
        const buf = new Uint8Array(await f.arrayBuffer());
        files.push({ rel_path: relativePath(f), data_base64: bytesToBase64(buf) });
      }
      busyLabel = `Importing ${files.length} file${files.length === 1 ? "" : "s"} into vault…`;
      const res = await api.importBundle({
        format: source,
        target_dir: targetDir.trim(),
        files,
      });
      finishImport(res);
    } catch (err) {
      errorMsg = errReason(err);
    } finally {
      busy = false;
      busyLabel = "";
    }
  }

  async function runLocalPathImport(): Promise<void> {
    const src = localPath.trim();
    if (busy || !src) return;
    busy = true;
    busyLabel = `Importing from ${src}…`;
    errorMsg = "";
    report = null;
    try {
      const res = await api.importPath({
        source_path: src,
        format,
        target_dir: targetDir.trim(),
      });
      finishImport(res);
    } catch (err) {
      errorMsg = errReason(err);
    } finally {
      busy = false;
      busyLabel = "";
    }
  }

  function onFilePicked(e: Event): void {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) void prepare({ kind: "file", files: [file] });
  }

  function onFolderPicked(e: Event): void {
    const input = e.currentTarget as HTMLInputElement;
    const picked = input.files ? Array.from(input.files) : [];
    input.value = "";
    if (picked.length > 0) void prepare({ kind: "folder", files: picked });
  }

  function onDrop(e: DragEvent): void {
    e.preventDefault();
    dragOver = false;
    if (busy) return;
    const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (dropped.length) void prepare({ kind: dropped.length === 1 ? "file" : "folder", files: dropped });
  }

  function handleClose(): void {
    if (busy) return;
    pending = null;
    closeImportModal();
    onclose?.();
  }

  const firstOpenTarget = $derived(report?.first_open_path || report?.created_paths?.[0] || "");

  $effect(() => {
    if (importNotesModal.open && !wasOpen) {
      wasOpen = true;
      pending = null;
      format = "auto";
      targetDir = importNotesModal.targetDir || "Imported";
      localPath = "";
      errorMsg = "";
      report = null;
    } else if (!importNotesModal.open) {
      wasOpen = false;
    }
  });
</script>

{#if importNotesModal.open}
  <Dialog label="Import notes" center onclose={handleClose} testid="import-notes-modal">
    <div class="imp-modal">
      <header class="imp-head">
        <div class="imp-title">
          <Icon name="move-in" size={16} />
          <strong>Import Notes &amp; Databases</strong>
        </div>
        <button type="button" class="icon-btn" aria-label="Close import modal" disabled={busy} onclick={handleClose}>
          <Icon name="close" size={15} />
        </button>
      </header>

      <div class="imp-body">
        <!-- Source format cards -->
        <div class="field-group">
          <span class="field-label">1. Choose a source</span>
          <div class="fmt-grid" role="group" aria-label="Import source format">
            {#each visibleFormatCards as card (card.id)}
              <button
                type="button"
                class="fmt-card"
                class:active={format === card.id}
                aria-pressed={format === card.id}
                disabled={busy}
                onclick={() => { format = card.id; report = null; }}
              >
                <div class="fmt-card-top">
                  <Icon name={card.icon} size={14} />
                  <strong>{card.title}</strong>
                </div>
                <span class="fmt-desc">{card.desc}</span>
              </button>
            {/each}
          </div>
        </div>

        {#if format === "obsidian"}
          <p class="guide">Choose the vault folder or a ZIP of it. Include your attachments so links can be resolved. Kandinsky skips community plugin installation. To keep editing the original files, use Open a folder instead.</p>
        {:else if format === "notion"}
          <p class="guide">In Notion, choose Export → Markdown &amp; CSV. Include subpages and files. Pick the downloaded ZIP or its extracted folder. Pages become notes and CSV databases become Bases.</p>
        {/if}
        <!-- Target vault folder -->
        <div class="field-group">
          <label class="field-label" for="kandinsky-import-target">2. Target vault folder</label>
          <div class="target-row">
            <Icon name="folder" size={14} />
            <input
              id="kandinsky-import-target"
              type="text"
              data-testid="import-target-dir"
              placeholder="Imported (or leave blank for vault root)"
              bind:value={targetDir}
              oninput={() => { report = null; }}
              disabled={busy}
            />
          </div>
        </div>

        <!-- 1 & 2: Dropzone + File Picker + Folder Picker -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="dropzone"
          class:drag={dragOver}
          class:disabled={busy}
          ondragover={(e) => { e.preventDefault(); if (!busy) dragOver = true; }}
          ondragleave={() => (dragOver = false)}
          ondrop={onDrop}
        >
          {#if busy}
            <div class="spinner-row" role="status">
              <span class="spinner" aria-hidden="true"></span>
              <span>{busyLabel || "Importing notes…"}</span>
            </div>
          {:else}
            <p class="drop-title">Drop a <code>.zip</code>, <code>.one</code>, <code>.html</code>, <code>.md</code>, or <code>.csv</code> here</p>
            <div class="picker-btns">
              <label class="pick-btn primary">
                <Icon name="file" size={13} />
                <span>Pick File / .zip / .one</span>
                <input
                  type="file"
                  class="sr-file"
                  accept=".zip,.one,.html,.htm,.md,.csv"
                  data-testid="import-file-input"
                  onchange={onFilePicked}
                />
              </label>
              <label class="pick-btn">
                <Icon name="folder-open" size={13} />
                <span>Pick Folder</span>
                <input
                  type="file"
                  class="sr-file"
                  multiple
                  use:webkitDir
                  data-testid="import-folder-input"
                  onchange={onFolderPicked}
                />
              </label>
            </div>
          {/if}
        </div>

        {#if devMode}
          <!-- 3: Local Path on Disk -->
          <div class="field-group">
            <label class="field-label" for="kandinsky-import-local">Or import from a local path on disk</label>
            <div class="local-row">
              <input
                id="kandinsky-import-local"
                type="text"
                data-testid="import-local-path"
                placeholder="C:\path\to\Notion-Export or section.one…"
                bind:value={localPath}
                disabled={busy}
                oninput={() => { if (pending?.kind === "local") pending = null; }}
                onkeydown={(e) => { if (e.key === "Enter" && localPath.trim()) { e.preventDefault(); void prepare({ kind: "local", path: localPath.trim() }); } }}
              />
              <button
                type="button"
                class="imp-submit-btn"
                data-testid="import-local-submit"
                disabled={busy || !localPath.trim()}
                onclick={() => void prepare({ kind: "local", path: localPath.trim() })}
              >Review path</button>
            </div>
          </div>
        {/if}

        {#if pending && !busy}
          <div class="review" tabindex="-1" bind:this={review} role="group" aria-label="Review import">
            <strong>3. Review import</strong>
            <p>{pending.kind === "local" ? pending.path : pending.kind === "file" ? pending.files[0].name : bundle.included.length + (bundle.included.length === 1 ? " file" : " files")}
              → <b>{targetDir.trim() || "Vault root"}</b> · {visibleFormatCards.find(c => c.id === bundle.source)?.title}</p>
            {#if pending.kind === "folder"}
              {#if bundle.skipped}<p>Excluded {bundle.skipped} hidden {bundle.skipped === 1 ? "file" : "files"} before import.</p>{/if}
              {#if bundle.included.length}
                <details><summary>Preview file names</summary>
                  {#each bundle.included.slice(0, 10) as f}<div>{relativePath(f)}</div>{/each}
                  {#if bundle.included.length > 10}and {bundle.included.length - 10} more{/if}
                </details>
              {:else}
                <p>No files to import. Choose a folder with notes.</p>
              {/if}
            {/if}
            {#if pending.kind === "local"}
              <p>This path is on the computer hosting the vault.</p>
            {:else}
              <p>In a server workspace, the server receives {pending.kind === "file" ? "the entire file, including any hidden settings inside a ZIP" : "all included files"}. Remove private data first.</p>
            {/if}
            <button type="button" class="imp-submit-btn" disabled={pending.kind === "folder" && !bundle.included.length} onclick={confirmImport}>Start import</button>
            <button type="button" class="btn" onclick={() => { pending = null; errorMsg = ""; }}>Cancel selection</button>
          </div>
        {/if}
        {#if errorMsg}
          <div class="err-banner" role="alert">
            <Icon name="warning" size={14} />
            <span>{errorMsg}</span>
          </div>
        {/if}

        <!-- Import Summary Card -->
        {#if report}
          <section class="report-card" class:warning={report.warnings.length > 0}
            data-testid="import-report" tabindex="-1" bind:this={results} aria-label={resultTitle(report)}>
            <div class="report-top">
              <div class="report-title">
                {#if report.warnings.length}
                  <Icon name="warning" size={15} />
                {:else if report.created_paths.length}
                  <span class="ok-dot"><Icon name="check" size={13} /></span>
                {/if}
                <strong>{resultTitle(report)}</strong>
                <span class="dest-chip">→ {report.target_dir || "/"}</span>
              </div>
              {#if firstOpenTarget}
                <button
                  type="button"
                  class="open-imported-btn"
                  data-testid="import-open-btn"
                  onclick={() => { openPath(firstOpenTarget); handleClose(); }}
                >
                  <span>Open imported file</span>
                  <Icon name="arrow-right" size={13} />
                </button>
              {/if}
            </div>

            <div class="stat-tiles">
              <div class="stat-tile">
                <span class="stat-num">{report.notes_created}</span>
                <span class="stat-lbl">Notes created</span>
              </div>
              <div class="stat-tile">
                <span class="stat-num">{report.bases_created}</span>
                <span class="stat-lbl"><code>.base</code> databases</span>
              </div>
              <div class="stat-tile">
                <span class="stat-num">{report.attachments_saved}</span>
                <span class="stat-lbl">
                  {#if report.detected_format === "obsidian"}Attachments in original folders
                  {:else}Attachments in <code>{attachFolder}/</code>{/if}
                </span>
              </div>
            </div>

            {#if report.warnings.length > 0}
              <ul class="warn-list" aria-label="Import warnings">
                {#each report.warnings.slice(0, visibleWarnings) as warn, idx (idx)}
                  <li>{warn}</li>
                {/each}
              </ul>
              {#if report.warnings.length > visibleWarnings}
                <button type="button" class="btn" onclick={() => visibleWarnings += 10}>
                  Show more warnings ({report.warnings.length - visibleWarnings} left)
                </button>
              {/if}
            {:else if !report.created_paths.length}
              <p class="guide">The files may already be here. Check the source format and destination folder.</p>
            {/if}
            <p class="guide">Keep your export until you’ve checked your notes, links and attachments.</p>
            <button type="button" class="btn" onclick={()=>download("import-report.json",JSON.stringify(report,null,2))}>Download import report</button>
          </section>
        {/if}
      </div>
    </div>
  </Dialog>
{/if}

<style>
  .guide, .review { margin: 0; font-size: 13px; line-height: 1.5; color: var(--text-muted); overflow-wrap: anywhere; }
  .review { padding: 14px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg-alt); }
  .review strong, .review b { color: var(--heading); }
  .review p { margin: 6px 0; }
  .review details { margin: 8px 0; }
  .imp-modal {
    width: min(640px, 100%); min-width: 0; max-height: 88vh;
    display: flex; flex-direction: column;
    background: var(--bg-elev); border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg, 10px); box-shadow: var(--shadow-pop); overflow: hidden;
  }
  .imp-head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 12px 16px; border-bottom: 1px solid var(--border); background: var(--bg-alt);
  }
  .imp-title { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; color: var(--heading); }
  .icon-btn { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 5px; color: var(--text-muted); }
  .icon-btn:hover:not(:disabled) { background: var(--bg-hover); color: var(--text); }

  .imp-body { padding: 14px 16px 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 13px; }
  .field-group { display: flex; flex-direction: column; gap: 6px; }
  .field-label { font-size: 11.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); }

  .fmt-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
  .fmt-card {
    text-align: left; padding: 8px 10px; border-radius: 7px;
    border: 1px solid var(--border-strong); background: var(--bg);
    display: flex; flex-direction: column; gap: 3px; color: var(--text);
  }
  .fmt-card:hover:not(:disabled) { background: var(--bg-hover); }
  .fmt-card.active {
    border-color: var(--accent); background: var(--accent-soft);
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .fmt-card-top { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; }
  .fmt-desc { font-size: 11.5px; color: var(--text-muted); line-height: 1.35; }

  .target-row input, .local-row input { min-width: 0; }
  .target-row, .local-row { display: flex; align-items: center; gap: 8px; }
  .target-row {
    padding: 0 10px; border: 1px solid var(--border-strong); border-radius: 6px;
    background: var(--bg); color: var(--text-muted);
  }
  .target-row:focus-within { border-color: var(--accent); }
  .target-row input {
    flex: 1; border: 0; background: transparent; color: var(--text);
    font-family: var(--font-mono); font-size: 12.5px; padding: 7px 0; outline: none;
  }

  .dropzone {
    border: 1.5px dashed var(--border-strong); border-radius: 8px;
    background: var(--bg-alt); padding: 16px 14px; text-align: center;
    display: flex; flex-direction: column; align-items: center; gap: 10px;
    transition: border-color 0.12s, background 0.12s;
  }
  .dropzone.drag { border-color: var(--accent); background: var(--accent-soft); }
  .drop-title { margin: 0; font-size: 13px; color: var(--text-muted); }
  .drop-title code { font-family: var(--font-mono); font-size: 12px; color: var(--text); }
  .picker-btns { display: inline-flex; gap: 8px; flex-wrap: wrap; justify-content: center; }
  .pick-btn {
    position: relative; display: inline-flex; align-items: center; gap: 6px;
    padding: 6px 12px; border-radius: 6px; font-size: 12.5px; font-weight: 600;
    border: 1px solid var(--border-strong); background: var(--bg-elev); color: var(--text); cursor: pointer;
  }
  .pick-btn:hover { background: var(--bg-hover); }
  .pick-btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg, #fff); }
  .pick-btn.primary:hover { opacity: 0.92; }
  .sr-file { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }

  .spinner-row { display: inline-flex; align-items: center; gap: 9px; font-size: 13px; color: var(--text); padding: 6px 0; }
  .spinner {
    width: 15px; height: 15px; border-radius: 50%;
    border: 2px solid var(--border-strong); border-top-color: var(--accent);
    animation: imp-spin 0.75s linear infinite;
  }
  @keyframes imp-spin { to { transform: rotate(360deg); } }

  .local-row input {
    flex: 1; padding: 7px 10px; border-radius: 6px;
    border: 1px solid var(--border-strong); background: var(--bg); color: var(--text);
    font-family: var(--font-mono); font-size: 12.5px; outline: none;
  }
  .local-row input:focus { border-color: var(--accent); }
  .imp-submit-btn {
    padding: 7px 13px; border-radius: 6px; font-size: 12.5px; font-weight: 600;
    border: 1px solid var(--border-strong); background: var(--bg); color: var(--text); white-space: nowrap;
  }
  .imp-submit-btn:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); background: var(--accent-soft); }
  .imp-submit-btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .err-banner {
    display: flex; align-items: center; gap: 8px; padding: 8px 11px; border-radius: 6px;
    background: var(--red-soft); border: 1px solid color-mix(in srgb, var(--red) 35%, transparent);
    color: var(--red); font-size: 12.5px;
  }

  .report-card {
    border: 1px solid color-mix(in srgb, var(--green) 45%, var(--border));
    background: color-mix(in srgb, var(--green) 7%, var(--bg));
    border-radius: 8px; padding: 12px; display: flex; flex-direction: column; gap: 10px;
  }
  .report-card, .err-banner { overflow-wrap: anywhere; }
  .report-card.warning { border-color: var(--border-strong); background: var(--bg); }
  .report-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .report-title { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 7px; font-size: 13px; color: var(--text); }
  .ok-dot {
    display: grid; place-items: center; width: 20px; height: 20px; border-radius: 999px;
    background: var(--green-soft); color: var(--green);
  }
  .dest-chip { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); }
  .open-imported-btn {
    display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border-radius: 6px;
    font-size: 12px; font-weight: 600; background: var(--accent); color: var(--accent-fg, #fff);
  }
  .open-imported-btn:hover { opacity: 0.92; }

  .stat-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .stat-tile {
    background: var(--bg-elev); border: 1px solid var(--border); border-radius: 6px;
    padding: 8px 10px; display: flex; flex-direction: column; gap: 2px;
  }
  .stat-num { font-family: var(--font-mono); font-size: 17px; font-weight: 700; color: var(--heading); }
  .stat-lbl { font-size: 11.5px; color: var(--text-muted); }
  .stat-lbl code { font-family: var(--font-mono); font-size: 11px; }

  .warn-list {
    margin: 0; padding: 8px 10px; list-style: none; border-radius: 6px;
    background: var(--yellow-soft); border: 1px solid color-mix(in srgb, var(--yellow) 35%, transparent);
    display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text);
  }
  .warn-list li + li { border-top: 1px solid var(--border); padding-top: 4px; }
</style>
