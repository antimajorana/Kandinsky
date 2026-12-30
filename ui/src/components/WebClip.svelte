<script lang="ts">
  import Dialog from "./Dialog.svelte";
  import { clipPage, type Article } from "../lib/web-reading";

  let { page, source, onclose }: { page: Article; source:string; onclose:()=>void } = $props();
  // Freeze the preview while the original page continues to load.
  // svelte-ignore state_referenced_locally
  let title = $state(page.title || new URL(source).hostname);
  // svelte-ignore state_referenced_locally
  let what = $state(page.selected ? "selection" : page.blocks.length ? "article" : "source");
  let evergreen = $state(false);
  let saving = $state(false);
  let text = $derived(what === "selection" ? page.selected : what === "article" ? page.blocks.map(p=>p.text).join("\n\n") : "");
  let truncated = $derived(what === "article" ? page.truncated : what === "selection" && page.selectionTruncated);
  async function save(){
    if (saving || !title.trim()) return;
    saving = true;
    try { if (await clipPage(source, title, text, evergreen)) onclose(); }
    finally { saving = false; }
  }
</script>

<Dialog label="Save web clip" center onclose={() => { if (!saving) onclose(); }}>
  <form onsubmit={e => { e.preventDefault(); void save(); }}>
    <h2>Save to notes</h2>
    <label>Note title<input bind:value={title} maxlength="120" required /></label>
    <label>Include<select bind:value={what}>
      {#if page.selected}<option value="selection">Selected text</option>{/if}
      {#if page.blocks.length}<option value="article">Article text</option>{/if}
      <option value="source">Link only</option>
    </select></label>
    {#if text}<blockquote>{text.slice(0, 620)}{text.length>620 ? "…" : ""}</blockquote>{/if}
    {#if truncated}<small>Only the first part fits in this clip.</small>{/if}
    <small>Source · {source}</small>
    <label class="tag"><input type="checkbox" bind:checked={evergreen}/> Add #evergreen</label>
    <footer>
      <button type="button" class="btn btn-ghost" onclick={onclose} disabled={saving}>Cancel</button>
      <button class="btn btn-primary" disabled={saving || !title.trim()}>{saving ? "Saving…" : "Save note"}</button>
    </footer>
  </form>
</Dialog>

<style>
  form { width:min(440px, 85vw); padding:22px; display:grid; gap:14px; color:var(--text); background:var(--bg); border-radius:var(--radius); }
  h2 { margin:0; font-size:20px; }
  label { display:grid; gap:6px; font-size:13px; }
  input:not([type=checkbox]), select { box-sizing:border-box; width:100%; min-width:0; color:inherit; font:inherit; background:var(--bg-elev); border:1px solid var(--border); border-radius:var(--radius-sm); padding:8px; }
  blockquote { margin:0; max-height:18vh; overflow:auto; padding-left:12px; border-left:2px solid var(--accent); font:15px/1.5 var(--prose-font,serif); white-space:pre-line; }
  small, blockquote { color:var(--text-muted); overflow-wrap:anywhere; }
  small { max-height:10vh; overflow:auto; }
  footer,.tag { display:flex; gap:8px; align-items:center; }
  footer { justify-content:flex-end; }
</style>
