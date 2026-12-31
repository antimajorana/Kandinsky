<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../../lib/api";
  import { desktopApp } from "../../lib/web-links";
  import Icon from "../Icon.svelte";

  const repo = "https://github.com/antimajorana/Kandinsky";
  const links = [
    { title: "View releases", hint: "Find installers, updates and release notes.", path: "/releases", icon: "download" },
    { title: "Report a bug", hint: "Describe what happened and how to repeat it.", path: "/issues/new?template=bug.yml", icon: "flag" },
    { title: "Give feedback", hint: "Tell us what worked or where you got stuck.", path: "/issues/new?template=feedback.yml", icon: "pen" },
  ] as const;

  let version = $state<Awaited<ReturnType<typeof api.version>> | null>(null);
  let loading = $state(true);
  let copied = $state<"yes" | "failed" | null>(null);
  onMount(() => {
    void api.version().then((v) => { version = v; }, () => {}).finally(() => { loading = false; });
  });
  // A connected server can include extra fields. Copy only recognizable build identifiers.
  const release = $derived(version && /^\d+\.\d+\.\d+(?:[-+][0-9a-z.-]+)*$/i.test(version.version) ? version.version : "");
  const sourceRef = $derived(version?.commit && /^[0-9a-f]{7,40}$/i.test(version.commit) ? version.commit : "");
  const details = $derived([
    sourceRef && "commit " + sourceRef,
    version?.ui && /^[0-9a-f]{12}$/i.test(version.ui) && "interface " + version.ui,
    version && Number.isSafeInteger(version.plugin_api) && "plugin API " + version.plugin_api,
  ].filter(Boolean).join(" · "));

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
  <p data-testid="kandinsky-credit" class="credit">
    Kandinsky is based on <a href="https://github.com/Alneb/atlas" data-outside={desktopApp ? "" : undefined} target="_blank" rel="noreferrer">Atlas by Alneb</a>,
    AGPL-3.0-or-later · modified 2026-11-15
    {#if sourceRef} · <a href="{repo}/tree/{sourceRef}" data-outside={desktopApp ? "" : undefined} target="_blank" rel="noreferrer">Source code</a>{/if}
  </p>
</section>

<style>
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
</style>
