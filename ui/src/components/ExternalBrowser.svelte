<script lang="ts">
  import Dialog from "./Dialog.svelte";
  import Icon from "./Icon.svelte";
  import { desktopApp, openOutside } from "../lib/web-links";
  import { browserFor, browserNames, installedBrowsers, launchBrowser, rememberBrowser, webHost, type BrowserChoice } from "../lib/external-browser";
  import { toast } from "../lib/state.svelte";

  let { url }: { url: string } = $props();
  // Freeze the URL the user saw. An in-page redirect while the dialog is open must never change their choice.
  let address = $state("");
  let host = $derived(webHost(address));
  let choices = $state<BrowserChoice[]>([]);
  let loading = $state(false);
  let busy = $state(false);
  let remember = $state(false);
  let error = $state("");
  let generation = 0;
  function close() {
    generation++;
    address = "";
  }
  async function show(event: MouseEvent) {
    if (!desktopApp || event.shiftKey) return openOutside(url);
    const request = ++generation;
    address = url;
    choices = [];
    remember = !!browserFor(host);
    loading = true;
    busy = false;
    error = "";
    try {
      const installed = await installedBrowsers();
      if (request === generation) choices = installed;
    } catch {
      if (request === generation) error = "Could not check installed browsers. Try the system default.";
    } finally {
      if (request === generation) loading = false;
    }
  }
  async function launch(browser: BrowserChoice) {
    if (busy) return;
    busy = true;
    const request = generation;
    try {
      await launchBrowser(address, browser);
      if (request !== generation) return;
      if (!rememberBrowser(host, remember ? browser : undefined)) {
        toast("Page opened", "Could not save your browser preference on this device.", "error");
      }
      close();
    } catch {
      if (request === generation) error = `Could not open ${browserNames[browser]}. Check the installation or choose another browser.`;
    } finally {
      if (request === generation) busy = false;
    }
  }
</script>

<button type="button" class="icon-btn" title="Open in the browser (Shift+click for system default)" aria-label="Open in the browser"
  disabled={!webHost(url)} onclick={show}><Icon name="external-link" size={14} /></button>
{#if address}
  <Dialog label="Open in browser" onclose={close} center>
    <div class="browser-picker">
      <header>
        <h3>Open in browser</h3>
        <button type="button" class="icon-btn" aria-label="Close" onclick={close}><Icon name="close" size={16} /></button>
      </header>
      <bdi title={address}>{host}</bdi>
      <button type="button" class="btn" disabled={busy} onclick={() => launch("system")}>{browserNames.system}</button>
      {#each choices as choice (choice)}
        <button type="button" class="btn" disabled={busy} onclick={() => launch(choice)}>{browserNames[choice]}</button>
      {/each}
      {#if loading}<small role="status">Checking installed browsers…</small>{/if}
      {#if error}<small role="alert">{error}</small>{/if}
      <label><input type="checkbox" bind:checked={remember} disabled={busy} /> Remember for this site on this device</label>
      {#if remember}<small>Manage choices in Settings → Files &amp; Links.</small>{/if}
    </div>
  </Dialog>
{/if}

<style>
  .browser-picker { width: min(360px, 90vw); background: var(--bg-elev); border: 1px solid var(--border-strong); border-radius: var(--radius-xl); padding: 18px; box-shadow: var(--shadow-pop); display: flex; flex-direction: column; gap: 7px; color: var(--text); }
  header, label { display: flex; align-items: center; gap: 8px; }
  header { justify-content: space-between; }
  h3 { margin: 0; font: var(--journal-section); color: var(--heading); }
  bdi { color: var(--text-muted); overflow-wrap: anywhere; margin-bottom: 5px; }
  .btn { justify-content: start; padding: 7px 10px; }
  label { margin-top: 6px; font-size: calc(13px * var(--ui-scale, 1)); }
  small { color: var(--text-muted); }
  [role="alert"] { color: var(--red); }
</style>
