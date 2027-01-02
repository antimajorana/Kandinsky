<script lang="ts">
  import { onMount, tick } from "svelte";
  import { api, ownCore } from "../../lib/api";
  import { desktopApp, nativeWeb } from "../../lib/web-links";
  import { checkUpdate, releaseUrl, newerStableTag } from "../../lib/windows-updates";
  import { automatic, weeklyEnabled, downloadsEnabled, changePreference, download, stage, stopDownload, reveal, install } from "../../lib/windows-download.svelte";
  import { guest } from "../../lib/guest.svelte";
  import { plugins, inPhoneApp } from "../../lib/plugin-registry.svelte";
  import Icon from "../Icon.svelte";

  const repo = "https://github.com/antimajorana/Kandinsky";
  let weekly = $state(weeklyEnabled());
  let transfer = $state(downloadsEnabled());
  let preferenceError = $state(false);
  function changeWeekly(box: HTMLInputElement, downloads = false) {
    try {
      changePreference(downloads ? weekly : box.checked, downloads && box.checked);
      weekly = weeklyEnabled();
      transfer = downloadsEnabled();
      preferenceError = false;
    } catch {
      box.checked = downloads ? transfer : weekly;
      preferenceError = true;
    }
  }
  let update = $state<"idle" | "checking" | "failed" | "current">("idle");
  let checkButton = $state<HTMLButtonElement>();
  const pending = $derived(update === "checking" || !!download.busy || !!download.action);
  async function check() {
    if (pending) return;
    update = "checking";
    download.error = "";
    try {
      update = await checkUpdate() ? "idle" : "current";
    } catch { update = "failed"; }
  }
  async function startSetup(button: HTMLButtonElement) {
    if (pending || !ready) return;
    await install(ready);
    await tick();
    if (document.activeElement === document.body && !download.action) {
      (button.isConnected ? button : checkButton)?.focus();
    }
  }
  const links = [
    { title: "View releases", hint: "Find installers, updates and release notes.", path: "/releases", icon: "download" },
    { title: "Report a bug", hint: "Describe what happened and how to repeat it.", path: "/issues/new?template=bug.yml", icon: "flag" },
    { title: "Give feedback", hint: "Tell us what worked or where you got stuck.", path: "/issues/new?template=feedback.yml", icon: "pen" },
  ] as const;

  let version = $state<Awaited<ReturnType<typeof api.version>> | null>(null);
  let loading = $state(true);
  let copied = $state<"yes" | "failed" | null>(null);
  onMount(() => {
    const local = desktopApp && nativeWeb ? ownCore<Awaited<ReturnType<typeof api.version>>>("GET", "/api/version") : api.version();
    void local.then((v) => { version = v; }, () => {}).finally(() => { loading = false; });
    const refresh = (e: StorageEvent) => {
      if (e.key === automatic || e.key === null) {
        weekly = weeklyEnabled();
        transfer = downloadsEnabled();
      }
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  });
  // A connected server can include extra fields. Copy only recognizable build identifiers.
  const release = $derived(version && /^\d+\.\d+\.\d+(?:[-+][0-9a-z.-]+)*$/i.test(version.version) ? version.version : "");
  const ready = $derived.by(() => {
    const saved = download.ready?.tag;
    if (!saved || !release || (download.available && download.available !== saved)) return "";
    try {
      return newerStableTag(release, saved) ?? "";
    } catch { return ""; }
  });
  const tag = $derived(ready || download.available);
  const sourceRef = $derived(version?.commit && /^[0-9a-f]{7,40}$/i.test(version.commit) ? version.commit : "");
  const details = $derived([
    sourceRef && "commit " + sourceRef,
    version?.ui && /^[0-9a-f]{12}$/i.test(version.ui) && "interface " + version.ui,
    version && Number.isSafeInteger(version.plugin_api) && "plugin API " + version.plugin_api,
  ].filter(Boolean).join(" · "));
  let issue = $state("");
  let steps = $state("");
  let diagnostics = $state(false);
  const platform = desktopApp ? "Desktop app" : inPhoneApp ? "Android app" : "Browser (kandinsky serve)";
  const diagnosticText = $derived([
    release && "Kandinsky " + release, details, platform,
    plugins.loaded && ("Installed plugins: " + plugins.list.length + " · Load errors: " +
      plugins.list.filter(p => p.error || plugins.errors[p.id]).length),
    "Connection: " + (navigator.onLine ? "online" : "offline"),
  ].filter(Boolean).join("\n"));
  // Only an explicit click leaves the app. No log text, plugin names, paths, or note data are collected.
  const reportLink = $derived.by(() => {
    const url = new URL(repo + "/issues/new");
    url.searchParams.set("template", "bug.yml");
    url.searchParams.set("what", issue.trim());
    url.searchParams.set("steps", steps.trim());
    if (diagnostics) {
      url.searchParams.set("version", release);
      url.searchParams.set("logs", diagnosticText);
    }
    return url.href;
  });

  async function copyVersion() {
    try {
      await navigator.clipboard.writeText(["Kandinsky " + release, details].filter(Boolean).join(" · "));
      copied = "yes";
    } catch { copied = "failed"; }
  }
</script>

<section class="about" aria-label="About Kandinsky">
  <div class="build">
    <div class="identity" data-testid="kandinsky-version">
      <h3>Kandinsky {release}</h3>
      {#if release.includes("-beta.")}<span class="badge">Public beta</span>{/if}
    </div>
    {#if release}
      <button class="btn" type="button" onclick={copyVersion}>
        <Icon name={copied === "yes" ? "check" : "copy"} size={14} />Copy version
      </button>
    {/if}
  </div>
  {#if loading}<p>Loading version…</p>
  {:else if !release}<p>Version unavailable. You can still use the links below.</p>
  {:else if details}<p class="details">{details}</p>{/if}
  <div role="status">
    {#if copied === "yes"}Version copied.
    {:else if copied === "failed"}Clipboard unavailable. Select the version above and copy it manually.{/if}
  </div>
  {#if release.includes("-beta.")}
    <p class="advice">Try the beta with a copy of your notes. Keep a separate backup of important files.</p>
  {/if}
  {#if desktopApp && nativeWeb && !guest.info}
    <section class="updates" aria-label="Windows updates">
      <div class="row">
        <button class="btn" bind:this={checkButton} type="button" disabled={pending} onclick={check}>Check for updates</button>
        <div role="status">
          {#if update === "checking"}Checking…
          {:else if update === "failed"}Couldn’t verify the latest Windows release. Try again or view releases below.
          {:else if tag}<a href={releaseUrl(tag)} data-outside="" target="_blank" rel="noreferrer">View Kandinsky {tag} for Windows</a>
          {:else if update === "current"}No newer stable release found.{/if}
        </div>
      </div>
      {#if download.busy}
        <p role="status">Downloading and verifying {download.busy}… <button class="btn" type="button" onclick={stopDownload}>Cancel</button></p>
      {:else if download.action === "started"}
        <p role="status">Closing Kandinsky to start Windows setup…</p>
      {:else if ready}
        <p role="status">Checksum verified for {ready}. Confirming the update closes Kandinsky and starts Windows setup. Windows may warn about an unsigned installer.</p>
        <div class="row">
          <button class="btn primary" type="button" disabled={pending} onclick={e => startSetup(e.currentTarget)}>Install update</button>
          <button class="btn btn-ghost" type="button" disabled={pending} onclick={() => void reveal()}>Show in folder</button>
        </div>
      {:else if tag && update !== "failed"}
        <div class="row">
          <button class="btn primary" type="button" disabled={pending} onclick={() => void stage(tag)}>Download and verify</button>
        </div>
      {/if}
      {#if download.error}<p role="alert">{download.error}</p>{/if}
      <div class="row">
        <label><input type="checkbox" checked={weekly} onchange={e => changeWeekly(e.currentTarget)} /> Check weekly</label>
        {#if weekly}
          <label><input type="checkbox" checked={transfer} onchange={e => changeWeekly(e.currentTarget, true)} /> Download automatically</label>
        {/if}
      </div>
      {#if preferenceError}<p role="alert">Couldn’t save your preference. Weekly checks are still {weekly ? "on" : "off"}.</p>{/if}
      <p>Checks stable releases on GitHub. {transfer ? "Downloads happen in the background. " : ""}You decide when to install.</p>
    </section>
  {/if}
  <div class="links">
    {#each links as item}
      <a class="resource" href={repo + item.path} data-outside={desktopApp ? "" : undefined} target="_blank" rel="noreferrer">
        <Icon name={item.icon} size={16} />
        <span><b>{item.title}</b>{item.hint}</span>
        <Icon name="external-link" size={14} />
      </a>
    {/each}
  </div>
  <p>GitHub issues are public. Leave out personal notes, file paths and security details.</p>
  <details class="draft">
    <summary>Prepare a bug report</summary>
    <p>Describe the problem using sample data. Your draft stays here until you choose to open it on GitHub.</p>
    <label>What happened and what did you expect?
      <textarea rows="3" maxlength="600" bind:value={issue}></textarea>
    </label>
    <label>Steps to reproduce<textarea rows="3" maxlength="600" bind:value={steps}></textarea></label>
    <label><input type="checkbox" bind:checked={diagnostics} /> Include these diagnostics</label>
    {#if diagnostics}<pre>{diagnosticText}</pre>{/if}
    <p>Opening a draft sends the text to GitHub in a URL that may appear in browser history. Review it there before posting.</p>
    {#if reportLink.length > 2000}
      <p role="alert">Shorten the report to fit a browser link.</p>
    {:else if steps.trim() && issue.trim()}
      <a class="btn" href={reportLink} data-outside={desktopApp ? "" : undefined} target="_blank" rel="noreferrer">Review draft on GitHub</a>
    {/if}
  </details>
  <p class="policies">
    <a href="{repo}/blob/main/docs/ROADMAP.md" data-outside={desktopApp ? "" : undefined} target="_blank" rel="noreferrer">Roadmap and known issues</a> ·
    <a href="{repo}/blob/main/docs/PRIVACY.md" data-outside={desktopApp ? "" : undefined} target="_blank" rel="noreferrer">Privacy</a> ·
    <a href="{repo}/blob/main/docs/SECURITY.md" data-outside={desktopApp ? "" : undefined} target="_blank" rel="noreferrer">Security reports</a>
  </p>
  <p data-testid="kandinsky-credit" class="credit">
    Kandinsky is based on <a href="https://github.com/Alneb/atlas" data-outside={desktopApp ? "" : undefined} target="_blank" rel="noreferrer">Atlas by Alneb</a>,
    AGPL-3.0-or-later · modified 2026-11-15
    {#if sourceRef} · <a href="{repo}/tree/{sourceRef}" data-outside={desktopApp ? "" : undefined} target="_blank" rel="noreferrer">Source code</a>{/if}
  </p>
</section>

<style>
  .updates { display:grid; gap:8px; padding: 12px 0; border-top: 1px solid var(--border); }
  .updates p { max-width: 62ch; }
  .updates .row, .updates label { display:flex; flex-wrap:wrap; align-items:center; gap:8px 12px; }
  .updates label { gap:6px; }
  .updates a { color: var(--link); text-decoration: underline; }
  .about { color: var(--text-muted); line-height: 1.5; font-size: calc(13px * var(--ui-scale, 1)); overflow-wrap: anywhere; }
  .build, .identity { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .build { justify-content: space-between; }
  .identity, .details { user-select: text; }
  h3, p { margin: 0; }
  .badge { padding: 2px 8px; background: var(--accent-soft); color: var(--accent-strong); border-radius: var(--radius); font-size: .9em; }
  .btn { display: inline-flex; gap: 6px; align-items: center; }
  .details, .credit { font-size: .95em; }
  .advice { margin-top: 12px; color: var(--text); }
  .links { margin: 18px 0 12px; border-block: 1px solid var(--border); }
  .resource { display: flex; gap: 12px; align-items: center; padding: 13px 8px; color: inherit; text-decoration: none; }
  .resource + .resource { border-top: 1px solid var(--border); }
  .resource span { flex: 1; }
  .resource b { display: block; color: var(--heading); font-size: 1.05em; font-weight: 550; }
  .resource:hover, .resource:focus-visible { background: var(--bg-hover); }
  .resource:hover b, .credit a { color: var(--accent-strong); }
  .credit { margin-top: 22px; }
  .draft, .policies { margin-top: 14px; }
  .draft summary { font-weight: 550; color: var(--heading); cursor: pointer; }
  .draft label, .draft p, .draft a { display: block; margin-top: 10px; }
  .draft textarea, .draft pre { display:block; margin-top:4px; padding: 8px; width:100%; box-sizing:border-box; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text); background: var(--bg-alt); border: 1px solid var(--border); border-radius: var(--radius); }
  .policies a { color:var(--accent-strong); }
</style>
