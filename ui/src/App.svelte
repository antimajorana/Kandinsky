<script lang="ts">
  import { errText } from "./lib/text";
  import { initCssSnippets } from "./lib/css-snippets.svelte";
  import { initObsidianTheme } from "./lib/obsidian-theme.svelte";
  import { startCalendarReminders } from "./lib/reminders.svelte";
  import { load } from "./lib/prefs";
  import { allCommands, bindings, loadKeymap } from "./lib/keymap.svelte";
  import { loadPlugins, pluginUiPaused, watchPlugins } from "./lib/plugins.svelte";
  import { preparingInstall, reloadPluginMode } from "./lib/ui-reload";
  import { PANE_KINDS } from "./lib/panes";
  // Shell: tab sidebar (or the rail, with horizontal tabs) | dockview | status bar, plus palette
  // and toasts. Wires server events and keys.
  import { onMount } from "svelte";
  import { apiBase } from "./lib/api";
  import { installPreviews } from "./lib/preview";
  import IndexProgress from "./components/IndexProgress.svelte";
  import { api, connectEvents } from "./lib/api";
  import { watchServiceSignins } from "./lib/service-signin";
  import { emit, on, touches } from "./lib/bus";
  import { sweep, counts as hibernationCounts } from "./lib/hibernate";
  import { guardMiddlePaste } from "./lib/middle-paste";
  import { initDock, open, openPath, getDock, activeEditorId, navigate, steppedJustNow } from "./lib/dock";
  import { attachBrowserBack } from "./lib/back";
  import { attachTouch } from "./lib/touch";
  import { attachAppMenu } from "./lib/app-menu";
  import { paneComponents as components } from "./lib/pane-components";
  import type { FocusTarget } from "./lib/types";
  import { editors, lastEditorId, parkAll, searchRequest } from "./lib/registry";
  import { holdKeys } from "./lib/pane-host";
  import { homeDoc, openHome, shellTerminal, claudeTerminal } from "./lib/actions";
  import { openQuickCapture } from "./lib/quick-capture.svelte";
  import { appChord, matches, systemEditingChord } from "./lib/keys";
  import { palette, openPalette } from "./lib/palette.svelte";
  import { setCommands } from "./lib/context.svelte";
  import { app, toast, paintTheme } from "./lib/state.svelte";
  import { showNotice, withdrawNotice } from "./lib/notices";
  import { loadSettings, settings } from "./lib/settings.svelte";
  import { installDiagnostics } from "./lib/diagnostics";
  import { installNavInput } from "./lib/nav-input";
  import { invalidate, invalidateAll } from "./lib/raw";
  import { navigation } from "./lib/navigation.svelte";
  import NotionSidebar from "./components/NotionSidebar.svelte";
  import { attachTabs, tabs, whenNoTabs } from "./lib/tabs.svelte";
  import { attachPaneZoom } from "./lib/pane-zoom";
  import { attachGoneFiles } from "./lib/gone-files";
  import { attachFullscreen, fullscreen } from "./lib/fullscreen.svelte";
  import { attachPhone, keyboardBar, phone } from "./lib/phone.svelte";
  import { attachEink } from "./lib/eink";
  import { attachNativeShell, nativeShell } from "./lib/native-shell.svelte";
  import { attachPlayer } from "./lib/player.svelte";
  import PhoneBar from "./components/PhoneBar.svelte";
  import PhoneTop from "./components/PhoneTop.svelte";
  import { autosaveLayout, initWorkspaces, restoreLayout } from "./lib/workspaces";
  import { initBookmarks } from "./lib/bookmarks.svelte";
  import { initSidebar } from "./lib/sidebar.svelte";
  import { initRecent } from "./lib/recent";
  import "./lib/sidebar-blocks";
  import "./lib/core-libraries";
  import StatusBar from "./components/StatusBar.svelte";
  import Palette from "./components/Palette.svelte";
  import QuickCapture from "./components/QuickCapture.svelte";
  import Toasts from "./components/Toasts.svelte";
  import BinaryTrustModal from "./components/BinaryTrustModal.svelte";
  import GuestBar from "./components/GuestBar.svelte";
  import { guest, loadGuest } from "./lib/guest.svelte";
  import { startWhere } from "./lib/where.svelte";
  import { initFolderColors } from "./lib/folder-colors.svelte";
  import { initAgentFolders } from "./lib/oracle-explorer.svelte";
  import { installZenListeners } from "./lib/zen.svelte";
  import { installVoiceRecorderListener, voiceRecorder } from "./lib/voice-recorder.svelte";
  import { dropFilePrompt } from "./lib/attach";
  import DropFileChoiceModal from "./components/DropFileChoiceModal.svelte";
  import { pageHistoryModal } from "./lib/page-history.svelte";
  import { importNotesModal } from "./lib/import-modal.svelte";
  import { paperWorkflowModal, zoteroModal } from "./lib/paper-modals.svelte";
  import NotificationsModal from "./components/NotificationsModal.svelte";
  import { notificationsInbox, closeNotificationsModal } from "./lib/notifications-inbox.svelte";

  let dockEl: HTMLDivElement;
  let settingsReady: Promise<unknown> = Promise.resolve();
  let earlySearch: ReturnType<typeof holdKeys> | undefined;

  // shortcuts: defaults, `.kandinsky/keys.toml` overrides and script keys, all from one keymap
  const bound = $derived(bindings());

  /** Is the key for a pane matching `sel`? Inside it (or on its dock wrapper), or focus is nowhere (the pane redrew what held
   *  it) and it is the active pane. */
  function keeps(sel: string, target: HTMLElement | null): boolean {
    // the dock's wrapper (`dv-content-container`) holds the focus after a click on a tab: the pane is inside it
    if (target !== document.body) return !!target?.closest?.(sel) || (!!target?.matches?.(".dv-content-container") && !!target.querySelector(sel));
    return !!getDock()?.activePanel?.view.content.element.querySelector(sel);
  }

  // agents see the palette's commands (kandinsky_ui_commands) and run one as its key would (kandinsky_ui_command), in view
  $effect(() => setCommands(allCommands().map(({ id, title }) => ({ id, title }))));
  function runForAgent(id: string): void {
    const c = allCommands().find((x) => x.id === id);
    if (!c) return toast("An agent asked for a command this window does not have", id, "error");
    toast(`An agent ran “${c.title}”`);
    void Promise.resolve().then(() => c.run()).catch((e) => toast(`“${c.title}” failed`, errText(e), "error"));
  }

  function onKey(e: KeyboardEvent) {
    if (preparingInstall()) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if ((e.defaultPrevented && !palette.open) || systemEditingChord(e)) return;
    const target = e.target as HTMLElement | null;
    const inTerminal = !!target?.closest?.(".xterm"), inNote = !!target?.closest?.(".cm-editor.live-cm");
    if (!settings.config && !app.workspace) {
      for (const b of bindings(true)) {
        if (!matches(b.chord, e) || (b.cmd.where === "note" && !inNote)) continue;
        const shellKey = !appChord(b.chord) && !/^F\d{1,2}$/.test(b.chord.code);
        if ((inTerminal && shellKey && !b.cmd.fromTerminal) || (b.cmd.yieldTo && keeps(b.cmd.yieldTo, target))) return;
        e.preventDefault();
        e.stopPropagation();
        // Search and Replace share a query. Keep typing while settings decide whether the command is enabled.
        const search = b.cmd.id === "ui.search" || b.cmd.id === "ui.replace";
        if (search) earlySearch ??= holdKeys();
        void settingsReady.then(() => {
          const hit = bindings().find((x) => x.cmd.id === b.cmd.id);
          if (search && earlySearch) {
            const q = earlySearch.take();
            earlySearch = undefined;
            if (hit && q) searchRequest.q = q;
          }
          if (hit) void hit.cmd.run();
        });
        return;
      }
      return;
    }
    for (const b of bound) {
      if (!matches(b.chord, e) || (b.cmd.where === "note" && !inNote)) continue;
      // a terminal keeps every key without Super for its shell (Ctrl+W, Ctrl+K, Ctrl+B, Alt+…): from
      // there Kandinsky answers only Super keys, F-keys and commands marked `fromTerminal`
      const shellKey = !appChord(b.chord) && !/^F\d{1,2}$/.test(b.chord.code);
      if ((inTerminal && shellKey && !b.cmd.fromTerminal) || (b.cmd.yieldTo && keeps(b.cmd.yieldTo, target))) return;
      e.preventDefault();
      e.stopPropagation();
      void b.cmd.run();
      return;
    }
  }

  function focusPane(p: FocusTarget): void {
    switch (p) {
      case "today": openQuickCapture(); break;
      case "files": open({ kind: "files" }); break;
      case "search": open({ kind: "search" }); break;
      case "commands": openPalette("all"); break;
      case "terminal": shellTerminal(); break;
      case "claude": claudeTerminal(); break;
      case "editor": {
        const d = getDock();
        const ed = d?.panels.find((x) => editors.has(x.id));
        if (ed) { ed.api.setActive(); editors.get(ed.id)?.focus(); }
        break;
      }
      default: { const never: never = p; console.warn("[kandinsky] focus: unknown pane", never); }
    }
  }

  onMount(() => {
    installPreviews(); // hover previews of links and of the left bar's tabs
    installDiagnostics();
    // this window's vault is the active one: the capture box (kandinsky-capture) starts on the vault opened last
    const active = () => { if (!apiBase().startsWith("/remote/")) void api.vaultActive().catch(() => {}); };
    window.addEventListener("focus", active);
    if (document.hasFocus()) active(); // a switch loads the vault's page in a window that has the focus already
    paintTheme(app.theme); // cached choice first (no flash), then the real settings
    const settled = loadSettings().catch((err) => toast("Settings not loaded", errText(err), "error"));
    settingsReady = settled;
    // Load the chosen Home renderer while the saved workspace is read.
    // Leave mounting and focus to openHome once the layout has been applied.
    if (!nativeShell.on) void homeDoc().then(async ({ path }) => {
      const load = !path ? components.today : path.endsWith(".page") ? components.page : components.editor;
      await load();
    }).catch(() => {});
    const dock = initDock(dockEl, components);
    attachTabs(dock);
    // "if no tab is open home should open automatically" — in the phone app its native Home does that
    if (!nativeShell.on) whenNoTabs(dock, () => void openHome());
    attachPaneZoom(dock);
    attachGoneFiles(dock);
    attachFullscreen(dock, dockEl);
    const offPhone = attachPhone(dock);
    const offEink = attachEink(dock); // e-ink: a full refresh where ghosts come from
    const offNative = attachNativeShell();
    attachPlayer(); // the phone's player may already be playing: its state shown again
    // a browser's Back closes what is open, then goes back a place; a phone then leaves Kandinsky, a desktop stays in its vault.
    // A mouse's side button is taken by nav-input.ts as well: that step counts once.
    const offTouch = attachTouch(); // a long press is a right click; finger-sized targets are styles/touch.css
    const offMenu = attachAppMenu(); // the app's right-click menu where no part has its own (lib/app-menu.ts)
    const offBack = attachBrowserBack(() => !nativeShell.on, () => steppedJustNow() || navigate(-1), () => phone.on);
    // The tabs as they were left (a file of this vault — docs/guides/SHELL.md), unless the setting says to
    // start clean. Home is the first screen either way: restored layouts keep their panes, but home
    // is always there. `home = ""` brings back the classic Today pane.
    let stopLayout = () => {};
    // the phone app keeps its own tabs (the layout file is the desktop's: neither read nor written there)
    const started = nativeShell.on ? Promise.resolve() : settled
      .then(() => restoreLayout(settings.config?.ui.restore_layout !== false))
      // a start that cannot restore says why (the tabs as they were are lost for this start, Home opens)
      .catch((e) => { console.warn("[kandinsky] the tabs as they were could not be restored", e); return false; })
      .then(() => { stopLayout = autosaveLayout(); return openHome(); });
    // a window the desktop app rebuilt from the tray or a notification's click names the note to open (`?open=`)
    const asked = new URLSearchParams(location.search).get("open");
    if (asked) {
      if (/\.(md|markdown|txt)$/i.test(asked)) void components.editor().catch(() => {});
      const current = new URL(location.href);
      current.searchParams.delete("open");
      history.replaceState(history.state, "", current.href);
      void started.catch(() => {}).then(() => openPath(asked));
    }

    // a guest folder's window says so in its title and its bar (lib/guest.svelte.ts)
    Promise.all([api.workspace(), loadGuest()]).then(([w]) => {
      app.workspace = w;
      document.title = guest.info ? `Guest: ${w.name} — Kandinsky` : `${w.name} — Kandinsky`;
    }, (err) => console.warn("[kandinsky] workspace fetch failed", err));

    void loadKeymap().catch(() => {});
    initCssSnippets();
    const stopObsidianTheme = initObsidianTheme();
    const stopReminders = startCalendarReminders(settled);
    const checkUpdates = () => {
      if (!guest.info && (window as unknown as {__kandinskyNativeWeb?:boolean}).__kandinskyNativeWeb &&
          load("kandinsky.updates.weekly", false)) {
        void import("./lib/windows-updates").then(m => m.weeklyUpdate()).catch(() => {});
      }
    };
    const firstCheck = setTimeout(checkUpdates, 30000);
    const nextChecks = setInterval(checkUpdates, 86_400_000);
    // Warm the editor alone once Home has painted. Other panes hold early
    // keystrokes while loading; math and code renderers load on demand.
    let activeWindow = true;
    const warm = () => { if (activeWindow && !document.hidden) void components.editor().catch(() => {}); };
    const idle = () => {
      if ("requestIdleCallback" in window) requestIdleCallback(warm, { timeout: 3000 });
      else warm();
    };
    // Keep an idle Home lightweight on constrained devices. Explicit note
    // launches already request the editor above and never wait for idle time.
    const device = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    if (!asked && !device.connection?.saveData && (device.deviceMemory ?? Infinity) > 2) {
      void started.catch(() => {}).then(() => setTimeout(idle, 750));
    }
    void loadPlugins();
    // introspection for automation and the UX audit: what exists, by the app's own account
    (window as unknown as { __kandinsky: unknown }).__kandinsky = {
      commands: () => allCommands().map(({ id, title, source, keys }) => ({ id, title, source, keys })),
      paneKinds: PANE_KINDS,
      editor: () => { const id = activeEditorId() ?? lastEditorId(); const e = id ? editors.get(id) : undefined; return e ? { path: e.path, vim: e.vimMode(), ...e.snapshot() } : null; },
      // the profiler's long-day scenario (scripts/dev/profile-longday.mjs) drives tabs through these
      open: (path: string, line?: number) => openPath(path, line),
      run: (id: string) => allCommands().find((c) => c.id === id)?.run(),
      panes: () => getDock()?.panels.map((p) => ({ id: p.id, active: p.api.isActive })) ?? [],
      close: (id: string) => getDock()?.getPanel(id)?.api.close(),
      hibernate: (olderThanMs?: number) => sweep(olderThanMs),
      sleeping: () => hibernationCounts(),
    };

    void initRecent();
    const events = connectEvents(emit, (s) => (app.conn = s));
    const offs = [
      on("open", (e) => openPath(e.path, e.line)),
      on("notify", showNotice),
      on("withdraw", (e) => withdrawNotice(e.id)),
      on("focus", (e) => focusPane(e.pane)),
      on("palette", (e) => runForAgent(e.command)),
      on("fs", (e) => { if (e.paths.length) e.paths.forEach(invalidate); else invalidateAll(); }),
      on("fs", (e) => { if (touches(e.paths, (p) => p === settings.path)) loadSettings().catch(() => {}); }),
      on("fs", (e) => { if (touches(e.paths, (p) => p === ".kandinsky/keys.toml" || p.startsWith(".kandinsky/commands/"))) void loadKeymap().catch(() => {}); }),
      watchPlugins(),
      watchServiceSignins(),
      startWhere(),
      initWorkspaces(),
      initBookmarks(),
      initFolderColors(),
      initAgentFolders(),
      initSidebar(),
      installZenListeners(),
      installVoiceRecorderListener(),
      () => stopLayout(),
      offPhone,
      offEink,
      offNative,
      offBack,
      offTouch,
      offMenu,
    ];

    window.addEventListener("keydown", onKey, true);
    const offNav = installNavInput();
    const offMiddle = guardMiddlePaste();
    let roFrame = 0;
    const ro = new ResizeObserver(() => {
      if (roFrame) return;
      roFrame = requestAnimationFrame(() => {
        roFrame = 0;
        dock.layout(dockEl.clientWidth, dockEl.clientHeight);
      });
    });
    ro.observe(dockEl);
    // best effort: flush pending editor saves when the window goes away
    const beforeUnload = () => { void Promise.allSettled(parkAll()); };
    window.addEventListener("beforeunload", beforeUnload);

    return () => {
      activeWindow = false;
      stopObsidianTheme();
      stopReminders();
      clearTimeout(firstCheck);
      clearInterval(nextChecks);
      events.close();
      offs.forEach((f) => f());
      window.removeEventListener("keydown", onKey, true);
      offNav();
      offMiddle();
      window.removeEventListener("beforeunload", beforeUnload);
      if (roFrame) { cancelAnimationFrame(roFrame); roFrame = 0; }
      ro.disconnect();
      dock.dispose();
    };
  });
</script>

<div class="shell notion" class:full={fullscreen.on} class:phone={phone.on} class:typing={phone.on && keyboardBar.on} class:split={tabs.groups.filter((g) => g.visible).length > 1}>
  {#if phone.on && !nativeShell.on}<PhoneTop />{/if}
  {#if guest.info}<GuestBar />{/if}
  {#if pluginUiPaused}
    <div class="plugin-pause" role="region" aria-label="Plugin diagnostics">
      <span>UI plugins paused in this window. Server helpers can still run.</span>
      <button class="btn" type="button" onclick={() => void reloadPluginMode(false)}>Resume UI plugins</button>
    </div>
  {/if}
  <div class="main">
    <NotionSidebar />
    <div class="work">
      <div class="dock-wrap"><div class="dock" bind:this={dockEl}></div></div>
    </div>
  </div>
  <StatusBar />
  <!-- The keyboard toolbar imports the note editor. Leave it out of desktop startup. -->
  {#if phone.on}{#await import("./components/KeyboardBar.svelte") then bar}<bar.default />{/await}{/if}
  {#if phone.on && !nativeShell.on && !keyboardBar.on}<PhoneBar />{/if}
</div>
<IndexProgress />
{#if notificationsInbox.modalOpen}<NotificationsModal onclose={closeNotificationsModal} />{/if}
{#if navigation.customizing}{#await import("./components/sidebar/ShortcutDialog.svelte") then dialog}<dialog.default/>{/await}{/if}
<Palette />
<QuickCapture />
{#if voiceRecorder.open}{#await import("./components/VoiceRecorderModal.svelte") then dialog}<dialog.default/>{/await}{/if}
{#if dropFilePrompt.current}<DropFileChoiceModal />{/if}
{#if pageHistoryModal.open}{#await import("./components/PageHistoryModal.svelte") then dialog}<dialog.default/>{/await}{/if}
{#if importNotesModal.open}{#await import("./components/ImportNotesModal.svelte") then dialog}<dialog.default/>{/await}{/if}
{#if zoteroModal.open}{#await import("./components/ZoteroImportModal.svelte") then dialog}<dialog.default/>{/await}{/if}
{#if paperWorkflowModal.open}{#await import("./components/PaperWorkflowsModal.svelte") then dialog}<dialog.default/>{/await}{/if}
<Toasts />
<BinaryTrustModal />

<style>
  /* clip: the shell never scrolls, not even programmatically (focus/scrollIntoView) */
  :global(dialog.update-handoff) {
    background:var(--bg-elev); color:var(--text); border:1px solid var(--border);
    box-shadow:var(--shadow-pop); border-radius:var(--radius-lg); padding:16px 24px;
  }
  :global(dialog.update-handoff::backdrop) { background:var(--scrim); }
  .shell { position: fixed; inset: 0; display: flex; flex-direction: column; background: var(--bg-app); overflow: clip; }
  .plugin-pause { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 5px 12px; padding: 5px 12px; background: var(--accent-soft); color: var(--text); font-size: calc(13px * var(--ui-scale, 1)); border-bottom: 1px solid var(--border); }
  /* typing on a phone: the shell ends at the keyboard's top (a browser keeps its layout under it; the app's window is
     already above it, --keyboard 0), so the row above the keyboard sits on it and the note shrinks above */
  .shell.typing { bottom: var(--keyboard, 0px); }
  .main { flex: 1; min-height: 0; display: flex; overflow: clip; }
  /* the dock gets explicit edges, not height: 100% — WebKitGTK (the desktop app) resolves a percentage
     inside a stretched flex item against the content, and the dock grew to 2× the window (ui.log) */
  .work { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .dock-wrap { flex: 1; min-width: 0; min-height: 0; position: relative; overflow: clip; }
  .dock { position: absolute; inset: 0; }
  :global(html[data-shape="cards"]) .shell:not(.full):not(.phone) .dock { inset: 6px; }
  .notion :global(footer.status) { background: var(--bg-side, var(--bg-alt)); border-top: 1px solid var(--border); }
  /* fullscreen (lib/fullscreen.svelte.ts): the maximized pane and the left bar as icons (it opens on hover);
     the rest hidden, not unmounted, so nothing reloads. No frame round the pane: the accent-tinted border
     of an active group in a split meant nothing with one pane on screen. */
  .full .main > :global(:not(.work):not(.slot):not(.notion-slot)), .full :global(footer.status) { display: none; }
  .shell:is(.full, .phone) :global(.dockview-theme-kandinsky .dv-groupview) { border: 0; border-radius: 0; box-shadow: none; }
  .shell:is(.full, .phone) :global(.dockview-theme-kandinsky .dv-render-overlay) { border-radius: 0; }
  /* the phone (lib/phone.svelte.ts): the tab strip thumb-high and scrolling sideways; the shell under the system's bars */
  .phone { padding-top: env(safe-area-inset-top, 0px); }
  /* inside the phone app (lib/native-shell.svelte.ts) its native bars stand in for these, and for the system's insets */
  :global(.native-shell) .phone { padding-top: 0; }
  :global(.native-shell) .phone :global(.dv-tabs-and-actions-container), :global(.native-shell) .phone :global(footer.status) { display: none; }
  .phone .main > :global(:not(.work)) { display: none; } /* not even fullscreen's icon strip: the bottom bar takes its place */
  .phone :global(.dv-tabs-and-actions-container) { height: 42px; }
  .phone :global(.dv-tabs-container) { overflow-x: auto; scrollbar-width: none; }
</style>
