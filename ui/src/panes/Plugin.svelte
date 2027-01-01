<script lang="ts">
  // A workspace plugin's view: mounts .kandinsky/plugins/<id>/<view> into this pane, and remounts it when a
  // file of the plugin changes (edit view.js → see it at once). Load errors are shown, never swallowed.
  // As a file's editor (`kandinsky.pane`, docs/guides/PLUGIN-API.md): the unsaved dot, Ctrl+S and saving on close.
  import { errText } from "../lib/text";
  import { api } from "../lib/api";
  import { onMount } from "svelte";
  import type { PaneProps } from "../lib/dock";
  import { setDirty } from "../lib/dock";
  import { currentPaneSpec } from "../lib/dock-instance";
  import { app, toast } from "../lib/state.svelte";
  import { paneParks, pluginAnchors } from "../lib/registry";
  import { plugins, loadPlugins, loadView, pluginApi, pluginOn, pluginUiPaused, type PluginPane } from "../lib/plugins.svelte";
  import { logPlugin } from "../lib/plugin-log.svelte";
  import { paneScope } from "../lib/plugin-registry.svelte";
  import { openSettingsAt } from "../lib/settings-nav.svelte";
  import { on, touches } from "../lib/bus";

  let { spec, panel }: PaneProps<"plugin"> = $props();
  let host: HTMLDivElement;
  let error = $state("");
  let cleanup: (() => void) | undefined;
  let scope = paneScope();
  let generation = 0;
  let disposed = false;
  let viewPath = "";
  let viewText: string | null = null;
  // the mounted view's hooks; reset on every mount, so an older mount's calls change nothing
  let saver: (() => void | Promise<void>) | undefined;
  let goTo: ((anchor: string) => void) | undefined;
  let anchorReady = false;

  function registerAnchor() {
    if (!anchorReady || !goTo) return;
    pluginAnchors.set(panel.id, goTo);
    const { anchor } = currentPaneSpec(panel.id, spec);
    if (anchor) {
      panel.updateParameters({ anchor: undefined });
      goTo(anchor);
    }
  }

  /** The editor contract of one mount: calls from a mount that was replaced are ignored. */
  function paneOf(mine: number): PluginPane {
    const live = () => mine === generation;
    return {
      setDirty: (d) => { if (live()) setDirty(panel.id, !!d); },
      onSave: (fn) => { if (live()) saver = fn; return () => { if (saver === fn) saver = undefined; }; },
      onAnchor: (fn) => {
        if (live()) { goTo = fn; registerAnchor(); }
        return () => {
          if (!live() || goTo !== fn) return;
          goTo = undefined;
          pluginAnchors.delete(panel.id);
        };
      },
      close: () => { if (live()) panel.close(); },
    };
  }

  /** Saves through the view's hook while there is something unsaved: resolving clears the dot, a failure keeps it. */
  async function save(): Promise<void> {
    if (!saver || !app.dirty[panel.id]) return;
    try {
      await saver();
      setDirty(panel.id, false);
    } catch (e) {
      logPlugin(spec.id, "save", e);
      toast(`${spec.title ?? spec.id}: not saved`, errText(e), "error");
      throw e;
    }
  }

  async function mount() {
    await save().catch(() => {}); // the plugin changed under unsaved work: save it before the view is replaced
    if (disposed) return;
    const mine = ++generation;
    cleanup?.();
    cleanup = undefined;
    scope.release();
    scope = paneScope();
    saver = goTo = undefined;
    anchorReady = false;
    pluginAnchors.delete(panel.id);
    setDirty(panel.id, false);
    host.replaceChildren();
    error = "";
    viewText = null;
    if (!plugins.loaded) await loadPlugins();
    const p = plugins.list.find((x) => x.id === spec.id);
    if (!p) { error = `No plugin "${spec.id}" in .kandinsky/plugins/.`; return; }
    if (p.error) { error = p.error; return; }
    if (!pluginOn(p)) { error = `"${p.title}" is switched off (Settings → Extensions).`; return; }
    try {
      viewPath = p.view ?? "";
      const [mod, text] = await Promise.all([
        loadView(p),
        viewPath ? api.file(viewPath).then((f) => f.text, () => null) : Promise.resolve(null),
      ]);
      if (mine !== generation) return;
      viewText = text;
      if (typeof mod.default !== "function") throw new Error("the module has no default export function (host, kandinsky) => …");
      const { anchor } = currentPaneSpec(panel.id, spec);
      const r = await mod.default(host, pluginApi(p, { path: spec.path, arg: spec.arg, anchor, pane: paneOf(mine), hold: scope.hold }));
      if (mine !== generation) { if (typeof r === "function") r(); return; }
      cleanup = typeof r === "function" ? r : undefined;
      if (anchor && currentPaneSpec(panel.id, spec).anchor === anchor) panel.updateParameters({ anchor: undefined });
      anchorReady = true;
      registerAnchor();
    } catch (e) {
      viewText = null;
      error = `${p.view}: ${errText(e)}`;
      console.error("[kandinsky] plugin", p.id, e);
    }
  }

  // Ctrl+S (⌘S) in the pane: the view's save, as in the core's editors (keys inside a view's own iframe stay there)
  function onKey(e: KeyboardEvent) {
    if (!saver || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s") return;
    e.preventDefault();
    e.stopPropagation();
    void save().catch(() => {});
  }

  onMount(() => {
    if (pluginUiPaused) return;
    void mount();
    paneParks.set(panel.id, save);
    let t: ReturnType<typeof setTimeout> | undefined, manifest = false, other = false;
    const prefix = `.kandinsky/plugins/${spec.id}/`;
    const off = on("fs", (e) => {
      if (!touches(e.paths, (p) => p.startsWith(prefix))) return;
      // a manifest change in any event of the burst reloads the plugin list, not only one in the last
      manifest ||= !e.paths.length || e.paths.some((p) => p.endsWith("plugin.toml"));
      other ||= !e.paths.length || !viewPath || e.paths.some((p) => p !== viewPath);
      clearTimeout(t);
      t = setTimeout(async () => {
        const m = manifest, o = other;
        manifest = other = false;
        if (!m && !o && viewPath && viewText !== null) {
          const cur = await api.file(viewPath).then((f) => f.text, () => null);
          if (cur !== null && cur === viewText) return;
        }
        await (m ? loadPlugins().then(mount) : mount());
      }, 250);
    });
    return () => {
      disposed = true; off(); clearTimeout(t); generation++; cleanup?.(); scope.release();
      if (paneParks.get(panel.id) === save) paneParks.delete(panel.id);
      pluginAnchors.delete(panel.id);
      setDirty(panel.id, false);
    };
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="plugin-pane" onkeydown={onKey}>
  {#if pluginUiPaused}
    <p class="paused">Resume UI plugins to use {spec.title ?? spec.id}.</p>
  {:else if error}
    <div class="plugin-error" role="alert">
      <strong>Plugin “{spec.id}” could not load</strong>
      <pre>{error}</pre>
      <button class="btn btn-ghost" onclick={() => openSettingsAt("plugins")}>Open Extensions</button>
    </div>
  {/if}
  <div class="plugin-host" role="region" aria-label={spec.title ?? spec.id} bind:this={host}></div>
</div>

<style>
  .plugin-pane { height: 100%; display: flex; flex-direction: column; background: var(--bg); }
  .plugin-host { flex: 1; min-height: 0; overflow: auto; }
  .paused { margin: 18px; color: var(--text-muted); }
  /* a view drawn as a block (view.js → mountBlock) is a tab already: no "open as a tab" button, which also sat past the edge */
  .plugin-host > :global(.block-pop) { display: none; }
  .plugin-error { margin: 18px; padding: 18px; border-inline-start: 3px solid var(--red); border-radius: var(--radius-lg); background: var(--card-bg); overflow: auto; }
  .plugin-error strong { font: var(--journal-section); color: var(--heading); }
  .plugin-error pre { white-space: pre-wrap; font: 12px var(--font-mono, monospace); margin: 8px 0; }
</style>
