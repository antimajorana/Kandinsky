<script lang="ts">
  import { onMount, tick } from "svelte";
  import Dialog from "./Dialog.svelte";
  import ContextMenu from "./ContextMenu.svelte";
  import Icon from "./Icon.svelte";
  import { ApiError } from "../lib/api";
  import { open, getDock } from "../lib/dock";
  import { confirmDialog } from "../lib/confirm";
  import { allCommands } from "../lib/keymap.svelte";
  import { buttonMenu, menuButtonKey, type MenuAt } from "../lib/menu";
  import { errText } from "../lib/text";
  import { deleteWorkspace, listWorkspaces, nameProblem, renameWorkspace, saveWorkspace, switchWorkspace,
    updateWorkspace, workspaceRevision, workspaceState, type WorkspaceRevision } from "../lib/workspaces";

  let { create, onclose }: { create: boolean; onclose: () => void } = $props();
  let ready = $state(false), busy = $state(false), error = $state("");
  let query = $state(""), mode = $state<"list" | "new" | "rename">("list");
  let name = $state(""), before = $state.raw<WorkspaceRevision>();
  const original = $derived(before?.record.name ?? "");
  let input = $state<HTMLInputElement>(), newButton = $state<HTMLButtonElement>();
  let menu = $state.raw<MenuAt | null>(null);
  const names = $derived(workspaceState.saved);
  const shortcuts = $derived(new Map(allCommands().filter(c => c.id.startsWith("workspace.") && c.keys).map(c => [c.id, c.keys])));
  const matches = $derived(names.filter(n => n.toLowerCase().includes(query.trim().toLowerCase())));
  const problem = $derived(!name.trim() || name.trim() === original ? "" : nameProblem(name, names));
  const count = getDock()?.panels.length ?? 0;

  async function edit(previous?: WorkspaceRevision) {
    let n = 1;
    const taken = new Set(names.map(s => s.toLowerCase()));
    while (taken.has("workspace " + n)) n++;
    before = previous;
    name = previous?.record.name ?? "Workspace " + n;
    mode = previous ? "rename" : "new";
    error = "";
    await tick();
    input?.focus();
    input?.select();
  }

  async function load() {
    error = "";
    try {
      const current = await listWorkspaces();
      ready = true;
      if (create || !current.length) await edit();
      else { await tick(); newButton?.focus(); }
    } catch (e) { error = errText(e); }
  }
  onMount(() => { void load(); });

  function cancel() {
    if (busy) return;
    if (mode === "list" || create || !names.length) return onclose();
    mode = "list";
    error = "";
    void tick().then(() => newButton?.focus());
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error = "";
    try { await action(); onclose(); }
    catch (e) { error = e instanceof ApiError && e.status === 409
      ? "This workspace changed. Reopen its options and try again." : errText(e); }
    finally { busy = false; }
  }

  // Keep the revision from before the question or rename form opens.
  async function change(target: string, action: "Update" | "Rename" | "Delete") {
    if (busy) return;
    busy = true;
    error = "";
    const trigger = document.activeElement;
    let selected: WorkspaceRevision;
    try { selected = await workspaceRevision(target); }
    catch (e) { error = errText(e); return; }
    finally {
      busy = false;
      await tick();
      if (trigger instanceof HTMLElement && document.activeElement === document.body) trigger.focus({ preventScroll: true });
    }
    if (action === "Rename") return edit(selected);
    const hint = action === "Update" ? "Replace the saved tabs, splits and sidebar with your current layout."
      : "Only the saved layout will be removed. Your files and open tabs stay in place.";
    if (await confirmDialog(`${action} “${target}”?`, hint, action))
      await run(() => action === "Update" ? updateWorkspace(selected) : deleteWorkspace(selected));
  }

  function options(e: MouseEvent, target: string) {
    menu = buttonMenu(e, "Workspace options", [
      { label: "Update from current layout…", icon: "check", run: () => change(target, "Update") },
      { label: "Rename…", icon: "edit", run: () => change(target, "Rename") },
      "sep",
      { label: "Delete…", icon: "trash", danger: true, run: () => change(target, "Delete") },
    ]);
  }
</script>

<Dialog label="Workspaces" onclose={cancel}>
  <section class="dialog">
    <header>
      <h2>{mode === "rename" ? "Rename workspace" : mode === "new" ? "New workspace" : "Workspaces"}</h2>
      {#if mode === "list" && ready}
        <button class="btn primary" bind:this={newButton} disabled={busy} onclick={() => edit()}><Icon name="plus" size={14}/> New workspace</button>
      {/if}
      {#if mode === "list"}<button class="icon-btn" aria-label="Close" onclick={cancel}><Icon name="close" size={16}/></button>{/if}
    </header>
    {#if !ready}
      {#if !error}<p role="status">Loading workspaces…</p>
      {:else}<button class="btn" onclick={load}>Try again</button>{/if}
    {:else if mode !== "list"}
      <form onsubmit={e => {
        e.preventDefault();
        if (name.trim() && name.trim() !== original && !problem)
          void run(() => before ? renameWorkspace(before, name) : saveWorkspace(name));
      }}>
        {#if mode === "new"}<p>Save {count === 1 ? "your open tab" : `your ${count} open tabs`}, splits and sidebar to reopen them together.</p>{/if}
        <label>Workspace name
          <input bind:this={input} bind:value={name} oninput={() => error = ""} aria-invalid={!!problem} spellcheck="false" disabled={busy} />
        </label>
        {#if problem && !busy && !error}<p class="problem" role="alert">{problem}</p>{/if}
        <div class="buttons">
          <button type="button" class="btn btn-ghost" onclick={cancel} disabled={busy}>Cancel</button>
          <button type="submit" class="btn primary" disabled={!name.trim() || !!problem || name.trim() === original || busy}>
            {mode === "rename" ? "Rename" : "Save workspace"}
          </button>
        </div>
      </form>
    {:else}
      {#if names.length > 6 || query}
        <input type="search" aria-label="Find a workspace" placeholder="Find a workspace…" bind:value={query}
          onkeydown={e => { if (!e.isComposing && e.key === "Enter" && matches.length) void run(() => switchWorkspace(matches[0])); }}/>
      {/if}
      <div class="list">
        {#each matches as item (item)}
          <div class="item">
            <button type="button" class="open" disabled={busy} onclick={() => run(() => switchWorkspace(item))}
              aria-label={item} aria-current={workspaceState.active === item ? "true" : undefined}>
              <Icon name="columns" size={16}/><span>{item}</span>
              {#if workspaceState.active === item}<small>Active</small>{/if}
              {#if shortcuts.has("workspace." + item)}<kbd>{shortcuts.get("workspace." + item)}</kbd>{/if}
            </button>
            <button type="button" class="more" disabled={busy} aria-haspopup="menu" aria-label={`Options for ${item}`}
              aria-expanded={menu?.trigger?.getAttribute("aria-label") === `Options for ${item}`}
              onkeydown={menuButtonKey} onclick={e => options(e, item)}><Icon name="more" size={16}/></button>
          </div>
        {:else}
          <p>{query ? "No matching workspaces" : "Save your open tabs to return to them later."}</p>
        {/each}
      </div>
    {/if}
    {#if error}<p class="problem" role="alert">{error}</p>
    {:else if workspaceState.indexUnavailable}<p class="problem" role="alert">Couldn’t read the workspace index. Only individually saved layouts are available.</p>{/if}
    {#if mode === "list" || !names.length}
      <footer>
        <button class="btn btn-ghost" disabled={busy} onclick={() => { onclose(); open({kind:"research", tool:"workspaces"}); }}>Import or export…</button>
        <button class="btn btn-ghost" disabled={busy} onclick={() => { onclose(); void import("../lib/recovery-center").then(m => m.showRecovery()); }}>Recovery Center…</button>
      </footer>
    {/if}
  </section>
  {#if menu}<ContextMenu {...menu} focusTriggerOnSelect onclose={() => menu = null}/>{/if}
</Dialog>

<style>
  .dialog { width: 460px; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; padding: 18px; border: 1px solid var(--border-strong); background: var(--bg-elev); box-shadow: var(--shadow-pop); color: var(--text); font: 400 calc(14px * var(--ui-scale, 1))/1.45 var(--font-ui); }
  header, footer, .buttons, .item, .open { display: flex; align-items: center; gap: 8px; }
  header, footer, .buttons { flex-wrap: wrap; }
  header, footer { justify-content: space-between; }
  h2 { margin: 0 auto 0 0; color: var(--heading); font: var(--journal-section); }
  p, small, footer { color: var(--text-muted); margin: 0; }
  form, label { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
  label { gap: 6px; font-weight: 500; }
  input { min-width: 0; width: 100%; padding: 7px 10px; font: inherit; font-weight: 400; color: var(--text); background: var(--bg); border-radius: var(--radius-sm); border: 1px solid var(--border-strong); }
  .buttons { justify-content: flex-end; }
  .list { overflow: auto; max-height: 45vh; }
  .item { border-radius: var(--radius-sm); gap: 0; }
  .open, .more { padding: 9px; border-radius: inherit; min-width: 0; }
  .open { flex: 1; text-align: left; }
  .open span { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .open[aria-current] { color: var(--accent-strong); font-weight: 600; }
  .more { color: var(--text-muted); }
  .open:hover, .more:hover { background: var(--bg-hover); }
  .problem { color: var(--red); overflow-wrap: anywhere; }
  footer { padding-top: 10px; border-top: 1px solid var(--border); }
  @media (any-pointer: coarse) { .open, .more { min-height: 44px; } .more { min-width: 44px; } }
</style>
