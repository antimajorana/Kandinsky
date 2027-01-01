<script lang="ts">
  import { tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import Dialog from "../Dialog.svelte";
  import Icon from "../Icon.svelte";
  import { checkedTheme, maxFileSize, readThemes, saveTheme, schemes, useTheme, type CustomTheme, type ThemeScope } from "../../lib/custom-themes";
  import { deviceLook, lookOf, navigation, workspaceThemes } from "../../lib/device-look.svelte";
  import { inPhoneApp } from "../../lib/eink";
  import { themeAccent } from "../../lib/palette-colors";
  import { settings } from "../../lib/settings.svelte";
  import { toast } from "../../lib/state.svelte";
  import { errText } from "../../lib/text";

  let { onclose }: { onclose: () => void } = $props();
  const systemDark = new MediaQuery("prefers-color-scheme: dark");

  function current(): CustomTheme {
    const look = lookOf(settings.config!.ui);
    return {
      format: "kandinsky-theme", version: 1, name: "", layout: navigation.theme,
      mode: look.theme, palette: look.palette, night: look.palette_dark ?? null,
      accent: (deviceLook.own && deviceLook.ui.accent || look.accent).trim(),
      shape: document.documentElement.dataset.shape === "cards" ? "cards" : "paper", compact: navigation.compact,
    };
  }
  let themes = $state.raw<CustomTheme[]>([]);
  let draft = $state<CustomTheme>(current());
  const activeShape = current().shape;
  const nativePhone = inPhoneApp();
  const canApplyToVault = $derived(!deviceLook.own && !nativePhone);
  let scope = $state<ThemeScope | null>(null);
  let selected = $state<number>(-1);
  let nameBox: HTMLInputElement, file: HTMLInputElement;
  let error = $state(""), hint = $state("");
  let deleting = $state(false), busy = $state(false);
  try { themes = readThemes(); } catch (e) { error = errText(e); }

  const original = $derived(themes[selected]);
  const unchanged = $derived(original && JSON.stringify(original) === JSON.stringify(draft));
  const mode = $derived(draft.mode === "system" ? (systemDark.current ? "dark" : "light") : draft.mode);
  const palette = $derived((mode === "dark" && draft.night) || draft.palette);
  const tint = $derived(themeAccent(draft.accent, mode === "light"));
  const layout = $derived(scope === "vault" ? navigation.theme : draft.layout);
  const shape = $derived(scope === "vault" ? activeShape : draft.shape);
  const compact = $derived(scope === "vault" ? navigation.compact : draft.compact);
  const previewAccent = $derived(tint && scope === "vault" ? draft.accent.toLowerCase() : tint);
  const edited = $derived(draft.name.trim());
  const serif = $derived(layout === "folio" || layout === "kandinsky");
  let preview = $state<HTMLDivElement>();
  let picker = $state("#000000");
  $effect(() => {
    void palette; void mode;
    if (!preview) return;
    if (tint) { picker = draft.accent; return; }
    const raw = getComputedStyle(preview).getPropertyValue("--accent").trim();
    picker = raw.replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3");
  });

  function choose(index: number) {
    selected = index;
    draft = themes[index] ? { ...themes[index] } : current();
    deleting = false;
    hint = error = "";
  }

  async function importFile(source?: File) {
    if (!source || busy) return;
    busy = true;
    hint = error = "";
    file.value = "";
    try {
      if (source.size > maxFileSize) throw Error("Choose a theme file no larger than 4 KB.");
      const record = checkedTheme(JSON.parse(await source.text()));
      selected = -1;
      draft = record;
      hint = "Imported for preview. Save to keep this theme.";
      if (themes.some(t => t.name.toLowerCase() === record.name.toLowerCase())) {
        hint = "You already have a theme with this name. Rename the copy before saving.";
      }
    } catch (e) { error = e instanceof SyntaxError ? "Choose a valid Kandinsky theme JSON file." : errText(e); }
    finally { busy = false; }
  }

  function exportFile() {
    hint = error = "";
    try {
      const entry = checkedTheme(draft);
      const safe = entry.name.replace(/[\\/:*?"<>|]/g, "-");
      const a = document.createElement("a");
      a.download = "Kandinsky-" + safe + ".json";
      a.href = URL.createObjectURL(new Blob([JSON.stringify(entry, null, 2)], { type: "application/json" }));
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { error = errText(e); }
  }

  async function apply() {
    if (busy || deleting || !scope || (scope === "vault" && !canApplyToVault)) return;
    hint = error = "";
    if (!edited) { nameBox.focus(); error = "Give this theme a name."; return; }
    const target = scope;
    busy = true;
    try {
      const entry = checkedTheme(draft);
      if (!unchanged) {
        themes = await saveTheme(original, entry);
        selected = themes.findIndex(t => t.name === entry.name);
      }
      const undo = await useTheme(entry, target);
      onclose();
      toast("Applied " + entry.name, target === "vault" ? "Colours saved in this vault." : "Across vaults on this device.", "success", 12000, {
        label: "Undo", run: async () => {
          try { await undo(); } catch (e) { toast("Couldn’t restore your previous look", errText(e), "error"); }
        },
      });
    } catch (e) { error = errText(e); busy = false; }
  }

  async function remove() {
    if (!original || busy) return;
    busy = true;
    const name = original.name;
    try {
      themes = await saveTheme(original, null);
      choose(-1);
      hint = "Removed “" + name + "” from saved themes.";
      busy = false;
      await tick();
      nameBox.focus();
    } catch (e) { error = errText(e); deleting = busy = false; }
  }
</script>

<Dialog label="My themes" center onclose={() => { if (!busy) onclose(); }}>
  <form class="editor" onsubmit={e => { e.preventDefault(); void apply(); }}>
    <header>
      <h2>My themes</h2>
      <div class="files">
        <input bind:this={file} type="file" accept=".json,application/json" hidden aria-label="Theme file"
          onchange={() => void importFile(file.files?.[0])} />
        <button class="btn" type="button" disabled={busy || deleting} onclick={() => file.click()}>
          <Icon name="upload" size={14} />Import
        </button>
        <button class="btn" type="button" disabled={busy || deleting} onclick={exportFile}>
          <Icon name="download" size={14} />Export
        </button>
      </div>
    </header>
    <fieldset disabled={busy || deleting}>
      {#if themes.length}
        <label class="wide">Saved themes
          <select value={selected} onchange={e => choose(Number(e.currentTarget.value))}>
            <option value={-1}>New from current appearance</option>
            {#each themes as t, i}<option value={i}>{t.name}</option>{/each}
          </select>
        </label>
      {/if}
      <div bind:this={preview} class="pal-sample mock wide" class:cards={shape === "cards"} class:compact
        data-theme={mode} data-palette={palette} data-layout={layout} aria-hidden="true"
        style:--accent={previewAccent || undefined}>
        <div class="rail"><i></i><i></i><i></i></div>
        <div class="side">
          <div class="paths"><i></i><i></i><i></i></div>
        </div>
        <div class="page">
          <div class="tabs"><i></i><i></i></div>
          <div class="note">
            <b class:serif>Weekend plans</b>
            <div class="line"><i></i>Sketch the coast</div>
            <div class="line"><i></i>Pack a picnic</div>
          </div>
        </div>
      </div>
      <label class="wide">Theme name
        <input bind:this={nameBox} bind:value={draft.name} maxlength="48" autocomplete="off" placeholder="Give this look a name" />
      </label>
      <label>Layout
        <select bind:value={draft.layout}>
          {#each workspaceThemes as t}<option value={t.id}>{t.name}</option>{/each}
        </select>
      </label>
      <label>Mode
        <select bind:value={draft.mode}>
          <option value="system">Follow system</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
      <label>Palette
        <select bind:value={draft.palette}>
          {#each Object.entries(schemes) as [id, name]}<option value={id}>{name}</option>{/each}
        </select>
      </label>
      <label>Night palette
        <select bind:value={draft.night}>
          <option value={null}>Same as day</option>
          {#each Object.entries(schemes) as [id, name]}<option value={id}>{name}</option>{/each}
        </select>
      </label>
      <div class="colour">
        <label>Accent
          <input type="color" value={picker} oninput={e => draft.accent = e.currentTarget.value} />
        </label>
        <input aria-label="Accent hex" type="text" maxlength="7" bind:value={draft.accent} placeholder="Auto" />
        {#if draft.accent}
          <button type="button" aria-label="Use palette accent" title="Use palette accent" onclick={() => draft.accent = ""}>
            <Icon name="close" size={14} />
          </button>
        {/if}
      </div>
      <label>Pane style
        <select bind:value={draft.shape}><option value="paper">Paper</option><option value="cards">Cards</option></select>
      </label>
      <label class="wide density"><input type="checkbox" bind:checked={draft.compact} />Compact navigation</label>
    </fieldset>
    {#if draft.accent && !tint}
      <p class="hint">Enter a six-digit hex colour, including the #.</p>
    {:else if scope !== "vault" && tint && tint !== draft.accent.toLowerCase()}
      <p class="hint">The preview adjusts this accent for readability in {mode} mode.</p>
    {/if}
    {#if error}<p role="alert">{error}</p>{:else if hint}<p role="status">{hint}</p>{/if}
    {#if deleting && original}
      <footer>
        <b>Delete “{original.name}”?</b>
        <button type="button" class="btn btn-ghost" disabled={busy} onclick={() => deleting = false}>Keep</button>
        <button type="button" class="btn btn-ghost danger" disabled={busy} onclick={remove}>Delete theme</button>
      </footer>
    {:else}
      <label class="apply-scope">Apply theme to
        <select bind:value={scope} disabled={busy} aria-describedby={scope === "vault" || !canApplyToVault ? "theme-scope-hint" : undefined}>
          <option value={null} disabled>Choose where to apply</option>
          <option value="device">All vaults on this device</option>
          <option value="vault" disabled={!canApplyToVault}>This vault’s colours</option>
        </select>
      </label>
      {#if scope === "vault" || !canApplyToVault}
        <p class="hint" id="theme-scope-hint">
          {#if scope === "vault" && canApplyToVault}
            The mode, palettes and accent are saved in this vault. Use the device option for the full theme.
          {:else if nativePhone}
            This phone supports the device-wide look.
          {:else}
            Turn off “Use one look across vaults” in Appearance to apply colours to this vault.
          {/if}
        </p>
      {/if}
      <footer>
        {#if original}
          <button type="button" class="btn delete" disabled={busy} onclick={() => { deleting = true; error = hint = ""; }}>Delete…</button>
        {/if}
        <button type="button" class="btn btn-ghost" disabled={busy} onclick={onclose}>Cancel</button>
        <button type="submit" class="btn primary" disabled={busy || !scope || (scope === "vault" && !canApplyToVault)}>{unchanged ? "Apply" : "Save and apply"}</button>
      </footer>
    {/if}
  </form>
</Dialog>

<style>
  .editor {
    width:min(520px,100%); max-height:calc(100dvh - 36px); overflow:auto;
    padding:clamp(14px,3vw,24px); background:var(--bg-elev); border:1px solid var(--border);
    border-radius:var(--radius-xl); box-shadow:var(--shadow-pop); font-size:calc(13px * var(--ui-scale,1));
  }
  header,footer,.files,.files button,.colour,.density { display:flex; gap:8px; align-items:center; }
  header,footer { flex-wrap:wrap; }
  header { justify-content:space-between; margin-bottom:16px; }
  h2 { margin:0; color:var(--heading); font-size:1.55em; letter-spacing:-.03em; }
  .files { gap:3px; }
  .files button,.delete { color:var(--text-muted); padding-inline:8px; gap:5px; }
  .files button:hover,.delete:hover,.colour button:hover { color:var(--text); background:var(--bg-hover); }
  fieldset { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px 16px; border:0; padding:0; margin:0; min-width:0; }
  label { display:grid; gap:5px; min-width:0; font-weight:500; color:var(--text); }
  .wide { grid-column:1/-1; }
  input:not([type=checkbox]),select {
    width:100%; min-width:0; height:34px; padding:4px 8px; font:inherit; font-weight:400;
    background:var(--bg); color:var(--text); border:1px solid var(--border-strong); border-radius:var(--radius);
  }
  input[type=checkbox] { margin:0; width:15px; height:15px; accent-color:var(--accent); }
  .colour { align-items:flex-end; gap:5px; }
  .colour label { flex:none; }
  .colour input[type=color] { padding:2px; min-width:38px; cursor:pointer; }
  .colour input[type=text] { font-family:var(--font-mono); }
  .colour button { display:grid; place-items:center; height:34px; width:26px; flex:none; border-radius:var(--radius); }
  p { line-height:1.5; margin:10px 0 0; overflow-wrap:anywhere; }
  .hint { color:var(--text-muted); font-size:.94em; }
  .apply-scope { margin-top:16px; }
  footer { margin-top:16px; justify-content:flex-end; }
  footer b,.delete { margin-right:auto; overflow-wrap:anywhere; }
  .danger,[role=alert] { color:var(--red); }
  .mock {
    height:clamp(112px,20vh,146px); display:flex; background:var(--bg-alt); color:var(--text);
    border:1px solid var(--border); border-radius:var(--radius-lg); overflow:hidden; font:13px var(--font-ui);
  }
  .mock i { display:block; height:4px; background:currentColor; opacity:.2; border-radius:3px; }
  .side { width:27%; box-sizing:border-box; padding:12px; }
  .rail,.paths { display:grid; align-content:start; gap:8px; }
  .rail { padding:12px 8px; border-right:1px solid var(--border); }
  .rail i { width:9px; height:9px; }
  .paths i:nth-child(2) { width:75%; }
  .paths i:first-child,.rail i:first-child { opacity:1; background:var(--accent); }
  .compact .paths { gap:5px; }
  .page { background:var(--bg); border-left:1px solid var(--border); flex:1; min-width:0; }
  .cards .page,.mock[data-layout=folio] .page { margin:6px 6px 6px 0; border:1px solid var(--border); border-radius:var(--radius-sm); }
  .mock[data-layout=folio] .page { margin-right:12%; font-family:"Source Serif 4",Georgia,serif; }
  .tabs { display:flex; gap:10%; padding:8px; border-bottom:1px solid var(--border); }
  .tabs i { width:21%; }
  .mock[data-layout=notion] .tabs i:first-child { border-radius:0; opacity:1; background:var(--heading); }
  .mock[data-layout=obsidian] .tabs i:first-child { height:7px; border-radius:var(--radius-sm) var(--radius-sm) 0 0; }
  .note { padding:clamp(4px,1.3vh,16px) 9%; }
  .note b { display:block; color:var(--heading); margin-bottom:5px; font-size:1.35em; letter-spacing:-.025em; }
  .note b.serif { font:500 1.4em "Source Serif 4",Georgia,serif; }
  .line { display:flex; align-items:center; gap:6px; line-height:1.55; }
  .line i { background:transparent; color:var(--accent); border:1px solid currentColor; width:10px; height:10px; opacity:1; }
  .line:last-child i { background:var(--accent); }
  @media(max-width:440px) {
    fieldset { grid-template-columns:minmax(0,1fr); gap:8px; }
    input:not([type=checkbox]),select { font-size:max(16px,1em); }
    .mock { font-size:11px; }
    .note { padding-inline:5%; }
    .side { padding:10px; }
  }
</style>
