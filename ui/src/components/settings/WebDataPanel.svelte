<script lang="ts">
  // Settings → Web: the web tabs' sign-ins and site data, forgotten on request (lib/web-links.ts `forgetWebData`). Web
  // tabs are frames of Kandinsky's page and share its network session, so their data cannot live apart; this empties it.
  import Icon from "../Icon.svelte";
  import { desktopApp, forgetWebData, framesAnything, nativeWeb } from "../../lib/web-links";

  import { browserNames, rememberBrowser, rememberedBrowsers } from "../../lib/external-browser";
  import { toast } from "../../lib/state.svelte";
  import { sweep } from "../../lib/hibernate";

  function sleepInactive() {
    const count = sweep(0, true);
    toast(count ? `${count} web ${count === 1 ? "tab" : "tabs"} sleeping` : "No inactive web tabs to put to sleep");
  }

  let rules = $state(desktopApp ? rememberedBrowsers() : []);
  function clearChoice(host: string) {
    if (!rememberBrowser(host)) toast("Could not forget this choice", "Check storage permissions on this device.", "error");
    rules = rememberedBrowsers();
  }

  import { nativeRequest } from "../../lib/native-web";
  import { confirmDialog } from "../../lib/confirm";
  import { errText } from "../../lib/text";
  let busy = $state(false);
  async function forget() {
    busy = true;
    try {
      if (!nativeWeb) return await forgetWebData();
      if (!(await confirmDialog("Forget web tab data?", "Close web tabs in all windows first. This clears their cookies, storage and cache on this device. Your notes and drafts stay.", "Forget"))) return;
      await nativeRequest("clear", {op:"forget"});
      toast("Web tab data cleared", "", "success");
    } catch (e) { toast("Could not clear site data", errText(e), "error"); }
    finally { busy = false; }
  }
</script>

{#if rules.length}
  <section class="settings-panel">
    <h3>Browser choices</h3>
    <p class="desc">These sites open outside Kandinsky on this device. Forget a choice to follow your usual link setting.</p>
    {#each rules as rule (rule.host)}
      <div class="browser-choice">
        <bdi>{rule.host}</bdi><span>{browserNames[rule.browser]}</span>
        <button type="button" class="btn btn-ghost" aria-label={`Forget browser for ${rule.host}`} onclick={() => clearChoice(rule.host)}>Forget</button>
      </div>
    {/each}
  </section>
{/if}

{#if framesAnything || nativeWeb}
  <section class="settings-panel web-data">
    <h3>Web tab memory</h3>
    <p class="desc">Free memory now. Sleeping sites reload when you return. Visible tabs and detected edits stay open. Save any web forms first.</p>
    <button class="btn btn-ghost" onclick={sleepInactive}>Sleep inactive web tabs</button>
    <h3>Sign-ins and site data</h3>
    <p class="desc">Web tabs keep cookies and other site data on this device. {nativeWeb ? "Close all web tabs before clearing. Separate browsing windows and external browsers have their own data." : "Clearing also signs you out of browsing windows."}</p>
    <button class="btn btn-ghost" disabled={busy} onclick={() => void forget()}><Icon name="trash" size={13} /> Forget sign-ins and site data…</button>
  </section>
{/if}

<style>
  .browser-choice { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 5px 0; border-top: 1px solid var(--border); }
  .browser-choice bdi { flex: 1; overflow-wrap: anywhere; }
  .browser-choice span { color: var(--text-muted); }
  h3 { margin: 10px 0 2px; } /* its look: SettingsPage */
  .desc { margin: 0 0 8px; color: var(--text-faint); font-size: calc(12.5px * var(--ui-scale, 1)); }
</style>
