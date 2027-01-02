<script lang="ts">
  // Vault navigation, open documents and the file tree share a resizable rail.
  import { onMount, tick, untrack } from "svelte";
  import { askNewNote, createNote } from "../lib/notes-system";
  import { api } from "../lib/api";
  import { notifyTrashed, trashForUndo } from "../lib/trash";
  import { app, toast } from "../lib/state.svelte";
  import { context } from "../lib/context.svelte";
  import { open, openPath } from "../lib/dock";
  import { materialsPane } from "../lib/materials";
  import { homeDoc, openWith } from "../lib/actions";
  import { builtinOn } from "../lib/builtin-plugins";
  import { openPalette } from "../lib/palette.svelte";
  import { openCaptures, openQuickCapture } from "../lib/quick-capture.svelte";
  import { openSettingsAt } from "../lib/settings-nav.svelte";
  import { chooseVault } from "../lib/vaults";
  import { showWorkspaces, workspaceState } from "../lib/workspaces";
  import { allCommands, keysOf, tipFor } from "../lib/keymap.svelte";
  import { chordLabel } from "../lib/keys";
  import type { AppTile } from "../lib/apps.svelte";
  import { navigation, shortcuts, hideShortcut, moveShortcut } from "../lib/navigation.svelte";
  import { settings } from "../lib/settings.svelte";
  import { paneIcon } from "../lib/panes";
  import { tabs, activate, closeTab, unsplit, pin, unpin, isPinned, pinId, setSidebarWidth, toggleSidebar, toggleSection } from "../lib/tabs.svelte";
  import { sidebarSize } from "../lib/sidebar-layout";
  import { verticalKeys } from "../lib/vertical-keys";
  import { fullscreen } from "../lib/fullscreen.svelte";
  import { toggleZenMode } from "../lib/zen.svelte";
  import { notificationsInbox, openNotificationsModal, requestNotificationsSync } from "../lib/notifications-inbox.svelte";
  import { bookmarks, bookmarkOf, bookmarkTitle, bookmarkIcon, bookmarkDetail, openBookmark, removeBookmark, moveBookmark, isFileStarred, toggleFileStar, type Bookmark } from "../lib/bookmarks.svelte";
  import { FOLDER_COLOR_PALETTE, getCustomFolderColor, setCustomFolderColor, getNoteIcon } from "../lib/folder-colors.svelte";
  import { plumbingFolderItems } from "../lib/oracle-explorer.svelte";
  import { toggleShowAll, treeView } from "../lib/tree-view.svelte";
  import { collapseFolders, revealPath, setOpen, TREE_SORT_OPTIONS, type TreeSort } from "../lib/file-tree.svelte";
  import { collapseRemoteFolders } from "../lib/remote-tree.svelte";
  import { load, save } from "../lib/prefs";
  import { tabMenuItems } from "../lib/sidebar.svelte";
  import { onFilesAddedOrRemoved } from "../lib/vault";
  import { onGitWorthyChange, refreshGitTree } from "../lib/gitstatus.svelte";
  import { VAULT_DRAG, dragRow } from "../lib/explorer/drag";
  import { dirOf, basename } from "../lib/paths";
  import { atPointer, below, buttonMenu, menuButtonKey, type MenuAt } from "../lib/menu";
  import { revealItems } from "../lib/reveal-items";
  import { pluginMenu } from "../lib/plugin-menus";
  import { moveTo } from "../lib/rename-file";
  import { editors, lastEditorId, openIntent } from "../lib/registry";
  import { errText } from "../lib/text";
  import type { TreeEntry } from "../lib/types";
  import Icon from "./Icon.svelte";
  import FileTree, { revealCurrentPath } from "./FileTree.svelte";
  import ContextMenu from "./ContextMenu.svelte";
  import type { MenuItem } from "../lib/menu";
  import InputDialog from "./InputDialog.svelte";
  import TrashModal from "./TrashModal.svelte";
  import { openImportModal } from "../lib/import-modal.svelte";

  const collapsed = $derived(tabs.sidebar.collapsed || fullscreen.on);
  let peek = $state(false);
  const wide = $derived(!collapsed || peek);
  const toggleLabel = $derived(fullscreen.on ? (peek ? "Hide sidebar" : "Show sidebar") : collapsed ? "Keep sidebar open" : "Collapse sidebar");
  let wsMenuOpen = $state(false);
  const favOpen = $derived(!tabs.sidebar.folded.includes("favorites"));
  const panesOpen = $derived(!tabs.sidebar.folded.includes("open"));
  const pagesOpen = $derived(!tabs.sidebar.folded.includes("pages"));
  let trashOpen = $state(false);
  let homePath = $state<string | null>(null);

  let roots = $state.raw<TreeEntry[]>([]);
  let error = $state("");
  let version = $state(0);
  let menu = $state<(MenuAt & { filter?: string; trigger?: HTMLElement; label?: string }) | null>(null);
  let dialog = $state<{ title: string; value?: string; hint?: string; ok?: string; confirm?: string; returnPath?: string; submit: (v: string) => void } | null>(null);
  let dropDir = $state<string | null>(null);
  let treeScroller = $state<HTMLElement>();
  let tree = $state<ReturnType<typeof FileTree>>();
  const sortKey = "kandinsky.tree.sort";
  const savedSort = load<TreeSort>(sortKey, "name-asc");
  let sort = $state<TreeSort>(TREE_SORT_OPTIONS.some((option) => option.id === savedSort) ? savedSort : "name-asc");
  const creationDir = $derived(tree?.creationDir() ?? "");
  const currentFile = $derived(context.active?.path ?? "");

  const isHomeActive = $derived(tabs.active === "today" || (!!homePath && context.active?.path === homePath));
  const cmds = $derived(allCommands());
  // Ctrl+K belongs to Link inside a note. Prefer the global palette key here.
  const searchKey = $derived(cmds.find(c => c.id === "ui.palette")?.alsoKeys?.[0] ?? keysOf("ui.palette"));
  const captureKey = $derived.by(() => {
    const c = cmds.find((x) => x.id === "ui.capture");
    return c?.keys ?? c?.alsoKeys?.[0];
  });
  const vaultKey = $derived(keysOf("ui.vault") ?? keysOf("ui.vault.next"));
  const nav = $derived(shortcuts());
  // Native title hints only appear under a pointer. Give keyboard users the
  // same names and shortcuts without keeping text alongside the icon rail.
  let hint = $state<{ title: string; top: number; left: number }>();
  function keyboardHints(root: HTMLElement) {
    let active: HTMLElement | null = null;
    function show() {
      if (!active?.isConnected || !active.matches(":focus-visible") || !active.title) return hide();
      const rect = active.getBoundingClientRect();
      const bounds = active.closest(".rail-scroll, .pins-list, .panes-mini")?.getBoundingClientRect();
      if (rect.bottom <= Math.max(0, bounds?.top ?? 0) || rect.top >= Math.min(innerHeight, bounds?.bottom ?? innerHeight)) {
        hint = undefined;
        return;
      }
      const width = Math.min(320, innerWidth * .42);
      hint = { title: active.title, top: rect.top + rect.height / 2, left: Math.min(rect.right + 10, innerWidth - width - 6) };
    }
    function hide() { active = null; hint = undefined; }
    function focus(e: FocusEvent) {
      if (!(e.target instanceof HTMLElement) || !e.target.matches(".nav-list .nav-row, .pane-mini-btn, .pin, .head-icon")) return;
      active = e.target;
      show();
    }
    function key(e: KeyboardEvent) { if (e.key === "Escape") hide(); }
    root.addEventListener("focusin", focus);
    root.addEventListener("focusout", hide);
    root.addEventListener("keydown", key);
    root.addEventListener("scroll", show, true);
    window.addEventListener("resize", show);
    return () => {
      root.removeEventListener("focusin", focus);
      root.removeEventListener("focusout", hide);
      root.removeEventListener("keydown", key);
      root.removeEventListener("scroll", show, true);
      window.removeEventListener("resize", show);
    };
  }
  const isAppActive = (a: AppTile) => a.key === "home" ? isHomeActive : a.ids.includes(tabs.active ?? "");
  function openAppId(a: AppTile) {
    return a.ids.find(id => id === tabs.active) ?? a.ids.find(id => tabs.open.includes(id));
  }
  function launchApp(a: AppTile) {
    const id = openAppId(a);
    if (id && a.key !== "home") activate(id);
    else a.open();
  }
  function onAppMenu(e: MouseEvent | KeyboardEvent, a: AppTile) {
    if (e instanceof KeyboardEvent && e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
    e.preventDefault();
    e.stopPropagation();
    const trigger = e.currentTarget as HTMLButtonElement;
    const rail = trigger.closest("nav");
    const move = (offset: -1 | 1) => {
      moveShortcut(a.key, offset);
      void tick().then(() => trigger.focus());
    };
    const hide = () => {
      hideShortcut(a.key, true);
      void tick().then(() => rail?.querySelector<HTMLButtonElement>(".tool-launcher")?.focus());
    };
    const id = openAppId(a);
    const i = nav.visible.findIndex(l => l.key === a.key);
    const items: MenuItem[] = [
      { label: "Move earlier", icon: "arrow-up", disabled: i <= 0, run: () => move(-1) },
      { label: "Move later", icon: "arrow-down", disabled: i >= nav.visible.length - 1, run: () => move(1) },
      { label: `Hide ${a.title} from the bar`, detail: "Keep in More tools", icon: "eye", run: hide },
      { label: "Customize sidebar…", icon: "sliders", run: () => { navigation.customizing = true; } },
    ];
    if (id) items.push("sep", { label: `Close ${a.title}`, icon: "close", run: () => closeTab(id) });
    if (e instanceof KeyboardEvent) {
      const r = trigger.getBoundingClientRect();
      menu = { x: r.right + 6, y: r.top, label: a.title, items, trigger };
    } else menu = atPointer(e, items);
  }
  const pinnedItems = $derived(
    tabs.pins.map((p) => {
      const id = pinId(p);
      const path = "path" in p.spec ? p.spec.path : undefined;
      return {
        id,
        title: p.title,
        icon: paneIcon(p.spec),
        path,
        tip: path ?? ("url" in p.spec ? p.spec.url : p.title),
        open: tabs.open.includes(id),
        active: tabs.active === id,
      };
    }),
  );

  // A plain file favorite already in Pinned only needs one row. Keep its saved
  // position for unpinning, and keep aliases, different views and heading links.
  const favorites = $derived.by(() => {
    const files = new Map<string, { id: string; title: string }>();
    for (const p of tabs.pins) {
      if (!("path" in p.spec) || !p.spec.path) continue;
      const { target } = bookmarkOf(p.spec);
      if (target.kind === "file") files.set(target.path, { id: pinId(p), title: p.title });
    }
    const pinned = new Map<string, Bookmark>();
    const visible = !files.size ? bookmarks.list : bookmarks.list.filter(b => {
      if (b.target.kind !== "file" || b.target.heading) return true;
      const pin = files.get(b.target.path);
      if (!pin || (b.title && b.title !== pin.title)) return true;
      pinned.set(pin.id, b);
      return false;
    });
    return { pinned, visible };
  });

  function onPinMenu(e: MouseEvent, p: { id: string; title: string; open: boolean }, viaButton = false) {
    e.preventDefault();
    e.stopPropagation();
    if (viaButton && menu?.trigger === e.currentTarget) { menu = null; return; }
    const items: MenuItem[] = [
      { label: p.open ? "Focus" : "Open", icon: "arrow-right", run: () => activate(p.id) },
      { label: "Unpin", icon: "pin", hint: keysOf("ui.tabs.pin"), run: () => unpin(p.id) },
    ];
    const index = tabs.pins.findIndex(t => pinId(t) === p.id);
    if (index < 0) return;
    if (tabs.pins.length > 1) {
      const trigger = e.currentTarget as HTMLElement;
      function move(delta: number) {
        pin(p.id, index + delta);
        void tick().then(() => trigger.focus());
      }
      items.push(
        { label: "Move up", icon: "arrow-up", disabled: !index, run: () => move(-1) },
        { label: "Move down", icon: "arrow-down", disabled: index === tabs.pins.length - 1, run: () => move(1) },
      );
    }
    const favorite = favorites.pinned.get(p.id);
    const { target } = bookmarkOf(tabs.pins[index].spec);
    if (favorite) items.push({ label: "Remove from Favorites", icon: "bookmark", run: () => void removeBookmark(favorite) });
    else if (target.kind === "file" && !target.heading && !isFileStarred(target.path)) {
      items.push({ label: "Add to Favorites", detail: "Keep it here after unpinning", icon: "bookmark", run: () => toggleFileStar(target.path) });
    }
    if (p.open) items.push("sep", { label: "Close", icon: "close", hint: keysOf("ui.close"), run: () => closeTab(p.id) });
    menu = viaButton ? buttonMenu(e, `Options for pinned ${p.title}`, items) : atPointer(e, items);
  }

  // The Open section is the vertical tabs layout. Apps with their own nav row and pins are already in the sidebar.
  const navAppIds = $derived(new Set(["settings", ...nav.visible.flatMap(a => a.ids)]));
  const settingsOpen = $derived(tabs.open.includes("settings"));
  function settingsMenu(e: MouseEvent | KeyboardEvent) {
    if (!settingsOpen || (e instanceof KeyboardEvent && e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10"))) return;
    e.preventDefault();
    e.stopPropagation();
    const trigger = e.currentTarget as HTMLButtonElement;
    const rect = trigger.getBoundingClientRect();
    menu = { x: rect.right + 6, y: rect.top, trigger, label: "Settings", items: tabMenuItems({ id: "settings", kind: "settings" }) };
  }
  const mainGroups = $derived(tabs.groups.filter(g => g.zone === "main"));
  const openPanes = $derived([...tabs.apps, ...mainGroups.flatMap(g => g.tabs)]
    .filter(t => !navAppIds.has(t.id) && !isPinned(t.id)));
  const showPanes = $derived(tabs.layout === "vertical" && openPanes.length > 0);

  // These lists keep clipped rows mounted. Only visible rows may subscribe
  // to the icon cache, or evicting an off-screen icon requests it again.
  const iconRows = new WeakMap<Element, (visible: boolean) => void>();
  const iconObserver = new IntersectionObserver(entries => {
    for (const entry of entries) iconRows.get(entry.target)?.(entry.isIntersecting);
  });
  function sidebarIcon() {
    let visible = $state(false);
    return {
      observe(node: Element) {
        iconRows.set(node, shown => { visible = shown; });
        iconObserver.observe(node);
        return () => { iconObserver.unobserve(node); iconRows.delete(node); };
      },
      read(path?: string) { return visible && path ? getNoteIcon(path) : null; },
    };
  }

  function onPaneMenu(e: MouseEvent, t: { id: string; path?: string; kind?: string }) {
    e.preventDefault();
    e.stopPropagation();
    menu = atPointer(e, tabMenuItems(t));
  }

  function moreTools(e: MouseEvent) {
    if (menu?.trigger === e.currentTarget) { menu = null; return; }
    const items: MenuItem[] = [
      { label: "Quick capture", icon: "edit", hint: captureKey && chordLabel(captureKey).join(" "), run: () => openQuickCapture() },
      { label: "Open Inbox", icon: "inbox", run: () => openCaptures() },
      { label: "Notifications", icon: "bell", count: notificationsInbox.totalBadgeCount, run: () => openNotificationsModal() },
      { label: "Focus mode", icon: "maximize", hint: keysOf("ui.zen"), run: () => void toggleZenMode() },
      "sep",
    ];
    for (const tile of nav.more) {
      items.push({ label: tile.key === "graph" ? "Graph" : tile.title, icon: tile.icon, hint: tile.keys && chordLabel(tile.keys).join(" "), run: () => launchApp(tile) });
    }
    if (builtinOn("manuscripts")) {
      items.push({label:"Citations", icon:"graph", run: () => open({kind:"research", tool:"citations"})});
    }
    items.push("sep",
      { label: "Vault health", icon: "search", run: () => open({kind:"research",tool:"vault"}) },
      { label: "Portable workspaces", icon: "grid", run: () => open({kind:"research",tool:"workspaces"}) },
      { label: "Import notes", icon: "arrow-down", run: () => openImportModal() },
      { label: "Extensions", icon: "plugin", run: () => openSettingsAt("plugins") },
      { label: "Customize sidebar…", icon: "sliders", run: () => { navigation.customizing = true; } },
    );
    if (settings.config?.developer_mode) items.push({label: "Check notifications now", icon: "refresh", run: () => void requestNotificationsSync()});
    const trigger = e.currentTarget as HTMLElement;
    const r = trigger.getBoundingClientRect();
    menu = { x: r.left, y: r.top - 6, items, label: "More tools", filter: "Find a tool", trigger };
  }

  function browseFiles() {
    open({ kind: "explorer", source: "vault", place: "" });
  }

  let currentInView = $state(false);
  $effect(() => {
    const scroller = treeScroller, path = currentFile, shown = pagesOpen;
    if (!scroller || !path || !shown) { currentInView = false; return; }
    let frame = 0;
    const measure = () => {
      frame = 0;
      const row = scroller.querySelector<HTMLElement>('.row[aria-current="true"]') ??
        scroller.querySelector<HTMLElement>(`.row[data-path="${CSS.escape(path)}"]`);
      if (!row) { currentInView = false; return; }
      const bounds = scroller.getBoundingClientRect(), r = row.getBoundingClientRect();
      currentInView = r.top >= bounds.top && r.bottom <= bounds.bottom;
    };
    const check = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const observer = new MutationObserver(check);
    observer.observe(scroller, { childList: true, subtree: true, attributeFilter: ["data-path", "aria-current"] });
    scroller.addEventListener("scroll", check, { passive:true });
    const resize = new ResizeObserver(check);
    resize.observe(scroller);
    check();
    return () => { cancelAnimationFrame(frame); observer.disconnect(); resize.disconnect(); scroller.removeEventListener("scroll", check); };
  });

  function fileOptions(e: MouseEvent) {
    if (menu?.trigger === e.currentTarget) { menu = null; return; }
    const trigger = e.currentTarget as HTMLButtonElement;
    const items: MenuItem[] = [
      { label: "Sort files…", icon: "list-ordered", run: () => showSortMenu(trigger) },
      { label: "Collapse all folders", icon: "chevrons-up", run: () => { collapseAll(); trigger.focus(); } },
      { label: "Reveal current file", icon: "folder-tree", disabled: !currentFile, run: () => { revealCurrent(); trigger.focus(); } },
      "sep",
      { label: "Import notes", icon: "arrow-down", run: () => openImportModal() },
      { label: "View as Base", icon: "table", run: () => open(materialsPane("")) },
      "sep",
      { label: treeView.showAll ? "Hide hidden files" : "Show hidden files", icon: "eye", run: () => { toggleShowAll(); trigger.focus(); } },
    ];
    if (creationDir) items.unshift({ label: "New folder at vault root…", icon: "folder-plus", run: () => { trigger.focus(); newFolder(""); } });
    menu = { ...below(e, items), trigger, label: "File options" };
  }

  function showSortMenu(trigger: HTMLButtonElement) {
    const items: MenuItem[] = TREE_SORT_OPTIONS.map((option) => ({
      label: option.label, icon: sort === option.id ? "check" : option.icon, hint: sort === option.id ? "Current" : undefined,
      run: () => {
        sort = option.id;
        save(sortKey, sort);
        if (sort === "modified") void refresh();
        trigger.focus();
      },
    }));
    const r = trigger.getBoundingClientRect();
    menu = { x: r.left, y: r.bottom, items, trigger, label: "Sort files" };
  }

  function revealCurrent() {
    if (!currentFile) return;
    if (!pagesOpen) toggleSection("pages");
    void revealCurrentPath(currentFile, context.active?.kind === "explorer");
  }

  function collapseAll() {
    collapseFolders();
    collapseRemoteFolders();
    if (treeScroller) treeScroller.scrollTop = 0;
  }

  let hoverT: ReturnType<typeof setTimeout> | undefined;
  let pointerAway = $state(false);
  function enterNav() {
    pointerAway = false;
    clearTimeout(hoverT);
    if (collapsed && !peek && !fullscreen.on) {
      hoverT = setTimeout(() => {
        if (collapsed && !fullscreen.on) peek = true;
      }, 220);
    }
  }
  function leaveNav() {
    clearTimeout(hoverT);
    pointerAway = true;
  }
  // Closing a menu outside the rail should also dismiss the temporary drawer.
  $effect(() => {
    if (!peek || !pointerAway || menu || wsMenuOpen || dialog || trashOpen || notificationsInbox.modalOpen) return;
    const close = setTimeout(() => { peek = false; }, 240);
    return () => clearTimeout(close);
  });
  $effect(() => { if (!collapsed && peek) peek = false; });
  $effect(() => { void peek; void collapsed; window.dispatchEvent(new Event("kandinsky-layout")); });

  function resizeKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const step = e.shiftKey ? 32 : 8;
    const sizes: Record<string, number> = {
      ArrowLeft: tabs.sidebar.width - step,
      ArrowRight: tabs.sidebar.width + step,
      Home: sidebarSize.min, End: sidebarSize.max, Enter: sidebarSize.initial,
    };
    if (!Object.hasOwn(sizes, e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    setSidebarWidth(sizes[e.key]);
  }

  let stopResize: (() => void) | null = null;
  function resize(e: PointerEvent) {
    e.preventDefault();
    stopResize?.();
    const x0 = e.clientX, w0 = tabs.sidebar.width;
    document.body.classList.add("kandinsky-resizing");
    const move = (ev: PointerEvent) => setSidebarWidth(w0 + ev.clientX - x0);
    const up = () => {
      document.body.classList.remove("kandinsky-resizing");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      stopResize = null;
    };
    stopResize = up;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
  const fail = (what: string) => (e: unknown) =>
    toast(what, e instanceof Error && /409/.test(e.message) ? "Something with that name already exists." : errText(e), "error");

  function newFile(dir: string) {
    dialog = { title: dir ? `New file in ${dir}/` : "New file here", hint: "Leave off the extension for a Markdown note (.md).", ok: "Create", submit: async (name) => {
      const path = join(dir, /\.[a-z0-9]+$/i.test(name) ? name : `${name}.md`);
      try {
        // A root-level blank note has a literal destination. Passing an empty dir to
        // newNote would silently route it beside the active note or into notes/.
        if (dir && /\.md$/i.test(path) && !name.includes("/")) {
          return createNote(name.replace(/\.md$/i, ""), undefined, dir);
        }
        const { written } = await api.createFile(path, "");
        if (written) openPath(path);
        else toast("Could not create the file", "Something with that name already exists.", "error");
      } catch (e) { fail("Could not create the file")(e); }
    } };
  }
  function newFolder(dir: string) {
    dialog = { title: dir ? `New folder in ${dir}/` : "New folder", ok: "Create", submit: async (name) => {
      try {
        await api.mkdir(join(dir, name));
        if (dir) setOpen(dir, true);
        if (!pagesOpen) toggleSection("pages");
      } catch (e) { fail("Could not create the folder")(e); }
    } };
  }
  function rename(path: string) {
    const name = basename(path);
    dialog = { title: `Rename ${name}`, value: name, ok: "Rename", returnPath: path, submit: (to) => {
      if (to === name) return;
      const renamed = join(dirOf(path), to);
      void moveTo(path, renamed).then(() => setTimeout(() => tree?.refocus(renamed), 300), fail("Could not rename"));
    } };
  }
  function remove(path: string) {
    dialog = { title: `Move “${path}” to the Trash?`, confirm: "Move to Trash", hint: "Restore it later from Vault Trash.", submit: async () => {
      try { notifyTrashed([await trashForUndo(path)]); } catch (e) { fail("Could not delete")(e); }
    } };
  }

  let draggedFavorite = $state<Bookmark | null>(null);
  function dropFavorite(e: DragEvent, target: Bookmark) {
    if (!draggedFavorite) return;
    e.preventDefault();
    void moveBookmark(draggedFavorite, bookmarks.list.indexOf(target));
    draggedFavorite = null;
  }

  function onFavMenu(e: MouseEvent, b: Bookmark, viaButton = false) {
    e.preventDefault();
    e.stopPropagation();
    const index = favorites.visible.indexOf(b);
    const move = async (direction: -1 | 1) => {
      const target = favorites.visible[index + direction];
      if (!target) return;
      await moveBookmark(b, bookmarks.list.indexOf(target));
      await tick();
      const label = `Options for ${bookmarkTitle(b)}`;
      Array.from(document.querySelectorAll<HTMLButtonElement>(".fav-options"))
        .find((button) => button.getAttribute("aria-label") === label)?.focus();
    };
    const items: MenuItem[] = [
      { label: "Open", icon: bookmarkIcon(b), run: () => void openBookmark(b) },
      { label: "Move up", icon: "arrow-up", disabled: index <= 0, run: () => void move(-1) },
      { label: "Move down", icon: "arrow-down", disabled: index >= favorites.visible.length - 1, run: () => void move(1) },
      { label: "Remove from Favorites", icon: "close", danger: true, run: () => void removeBookmark(b) },
    ];
    if (b.target.kind === "file") {
      const p = b.target.path;
      items.splice(1, 0, { label: "Copy path", icon: "copy", run: () => void navigator.clipboard.writeText(p).then(() => toast("Copied", p)) });
    }
    const trigger = e.currentTarget as HTMLElement;
    menu = viaButton ? { ...below(e, items), trigger, label: `Favorite options for ${bookmarkTitle(b)}` } : { ...atPointer(e, items), trigger, label: `Favorite options for ${bookmarkTitle(b)}` };
  }

  const rowOf = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>(".row[data-path]");
  function onContext(e: MouseEvent) {
    e.preventDefault();
    const row = rowOf(e);
    fileContext(row, e.clientX, e.clientY);
  }
  function fileContext(row: HTMLElement | null, x: number, y: number) {
    row?.focus({ preventScroll: true });
    const path = row?.dataset.path ?? "";
    const isDir = !row || row.classList.contains("is-dir");
    const dir = isDir ? path : dirOf(path);
    const items: MenuItem[] = [
      { label: "New file here…", icon: "file-text", run: () => newFile(dir) },
      { label: "New folder…", icon: "folder", run: () => newFolder(dir) },
      { label: "Import notes…", icon: "move-in", run: () => openImportModal(dir) },
    ];
    if (path && !isDir) {
      const starred = isFileStarred(path);
      items.push({ label: starred ? "Remove from Favorites" : "Add to Favorites", icon: "stamp", run: () => toggleFileStar(path) });
    }
    if (isDir && path) {
      items.push({ label: "View as Base", icon: "table", run: () => open(materialsPane(path)) });
      items.push(...plumbingFolderItems(path));
      const cur = getCustomFolderColor(path);
      items.push("sep", ...FOLDER_COLOR_PALETTE.map((c): MenuItem => ({
        label: `${cur === c.id ? "● " : ""}Color: ${c.label}`, icon: "circle", run: () => void setCustomFolderColor(path, c.id),
      })));
      if (cur !== null) items.push({ label: "Reset folder color", icon: "refresh", run: () => void setCustomFolderColor(path, null) });
    }
    items.push("sep", ...revealItems(path || dir, isDir));
    if (path && !isDir) items.push("sep", { label: "Open with…", icon: "plugin", run: () => openWith(path) });
    if (path) {
      items.push("sep",
        { label: "Rename…", icon: "edit", hint: "F2", run: () => rename(path) },
        { label: "Copy path", icon: "copy", run: () => void navigator.clipboard.writeText(path).then(() => toast("Copied", path)) },
        "sep",
        { label: "Delete…", icon: "trash", hint: "Del", danger: true, run: () => remove(path) });
    }
    items.push(...pluginMenu("file", { path: path || dir, dir: isDir }));
    menu = { x, y, trigger: row ?? undefined, items: items.map((item) => item === "sep" || "info" in item ? item : {
      ...item, run: () => { row?.focus({ preventScroll: true }); item.run(); },
    }) };
  }

  $effect(() => {
    treeScroller?.querySelectorAll(".row.drop-into").forEach((r) => r.classList.remove("drop-into"));
    if (dropDir) treeScroller?.querySelector(`.row[data-path="${CSS.escape(dropDir)}"]`)?.classList.add("drop-into");
  });
  const dirAt = (row: HTMLElement | null) => (!row ? "" : row.classList.contains("is-dir") ? row.dataset.path! : dirOf(row.dataset.path!));
  function onDragStart(e: DragEvent) {
    const row = rowOf(e), path = row?.dataset.path;
    if (!path || !e.dataTransfer) return;
    dragRow(e.dataTransfer, { vault: true, path, dir: row!.classList.contains("is-dir") });
  }
  function onDragOver(e: DragEvent) {
    if (!e.dataTransfer?.types.includes(VAULT_DRAG)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    dropDir = dirAt(rowOf(e));
  }
  function onDrop(e: DragEvent) {
    const from = e.dataTransfer?.getData(VAULT_DRAG);
    const dir = dirAt(rowOf(e));
    dropDir = null;
    if (!from) return;
    e.preventDefault();
    if (dirOf(from) === dir || dir === from || dir.startsWith(from + "/")) return;
    const to = join(dir, basename(from));
    moveTo(from, to).then(() => toast("Moved", `${from} → ${to}`), fail("Could not move"));
  }
  function onTreeKey(e: KeyboardEvent) {
    const row = rowOf(e);
    if (!row?.dataset.path) return;
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      const r = row.getBoundingClientRect();
      fileContext(row, r.left + 10, r.bottom);
    } else if (e.key === "F2") { e.preventDefault(); rename(row.dataset.path); }
    else if (e.key === "Delete") { e.preventDefault(); remove(row.dataset.path); }
  }

  // Keep the last listing while folded. Coalesce changes until Files is visible
  // again, including changes to the hidden-files preference.
  const treeVisible = $derived(wide && pagesOpen);
  let started = $state(false);
  let pending = $state(true);
  let listing = 0;
  async function refresh() {
    if (!treeVisible) { pending = true; return; }
    pending = false;
    const request = ++listing;
    try {
      const next = await api.tree(undefined, treeView.showAll);
      if (request !== listing) return;
      roots = next;
      error = "";
    } catch (err) {
      if (request !== listing) return;
      error = errText(err);
    }
    if (started) version++;
    started = true;
    if (!document.hidden && treeVisible) void refreshGitTree();
  }
  $effect(() => { if (pending && treeVisible) untrack(() => void refresh()); });
  let showAllSeen = untrack(() => treeView.showAll);
  $effect(() => { if (treeView.showAll !== showAllSeen) { showAllSeen = treeView.showAll; pending = true; } });

  onMount(() => {
    void homeDoc().then((h) => { homePath = h.path; });
    const offFiles = onFilesAddedOrRemoved(() => { pending = true; }, 500);
    const offGit = onGitWorthyChange(() => void refreshGitTree(), () => !collapsed || peek);
    const onFocus = () => void refreshGitTree();
    window.addEventListener("focus", onFocus);
    const onShown = () => { if (!document.hidden) void refreshGitTree(); };
    document.addEventListener("visibilitychange", onShown);
    const onActive = (e: Event) => revealPath((e as CustomEvent<string>).detail);
    window.addEventListener("kandinsky-active-file", onActive);
    const last = lastEditorId();
    const initialPath = context.active?.path || openIntent.path || (last ? editors.get(last)?.path : undefined);
    if (initialPath) revealPath(initialPath);
    return () => {
      stopResize?.();
      clearTimeout(hoverT);
      offFiles();
      offGit();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onShown);
      window.removeEventListener("kandinsky-active-file", onActive);
    };
  });
</script>

{#snippet pins(compact: boolean)}
  {#if pinnedItems.length > 0}
    <section class="pins-sec" class:compact aria-label="Pinned">
      {#if !compact}<div class="sec-row"><span class="sec-label">Pinned</span></div>{/if}
      <div class="pins-list" role="listbox" aria-label="Pinned tabs" data-testid="pins" {@attach verticalKeys(".pin")}>
        {#each pinnedItems as p (p.id)}
          {@const icon = sidebarIcon()}
          {@const customIcon = icon.read(p.path)}
          <div class="pin-row" role="presentation">
            <button
              {@attach icon.observe}
              type="button"
              class="pin"
              class:active={p.active}
              class:resting={!p.open}
              role="option"
              aria-selected={p.active}
              aria-label={p.title}
              title={p.open ? p.tip : `${p.tip} (pinned — click to open)`}
              data-tab-id={p.id}
              onclick={() => activate(p.id)}
              onmousedown={(e) => { if (e.button === 1) e.preventDefault(); }}
              onauxclick={(e) => { if (e.button === 1 && p.open) { e.preventDefault(); closeTab(p.id); } }}
              oncontextmenu={(e) => onPinMenu(e, p)}
            >
              {#if customIcon}<span class="fav-glyph">{customIcon}</span>{:else}<Icon name={p.icon} size={13} />{/if}
              {#if !compact}<span class="trunc">{p.title}</span>{/if}
            </button>
            {#if !compact}
              <button
                type="button"
                class="pane-close"
                aria-label="Options for pinned {p.title}"
                title="Pin options"
                aria-haspopup="menu"
                data-pin={p.id}
                aria-expanded={menu?.trigger?.dataset.pin === p.id}
                onkeydown={menuButtonKey}
                onclick={(e) => onPinMenu(e, p, true)}
              >
                <Icon name="more" size={14} />
              </button>
            {/if}
          </div>
        {/each}
      </div>
    </section>
  {/if}
{/snippet}

<div class="slot notion-slot" style:width={collapsed ? "var(--sb-collapsed-w)" : `${tabs.sidebar.width}px`}>
  <aside class="notion-sidebar" class:wide class:peek={collapsed && peek} {@attach keyboardHints}
    style:width={wide ? `${tabs.sidebar.width}px` : undefined} aria-label="Workspace navigation" onmouseenter={enterNav} onmouseleave={leaveNav} data-testid="sidebar">
    {#if wide}
      <header class="vault-head">
        <button class="vault-btn" onclick={() => void chooseVault()} title={vaultKey ? `${app.workspace?.root ?? ""} — switch vault (${vaultKey})` : `${app.workspace?.root ?? ""} — switch vault`}>
          <svg class="brand-emblem" viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
            <defs>
              <radialGradient id="kc-notion-halo" cx="42%" cy="58%" r="48%">
                <stop offset="0%" stop-color="#7d97f4" stop-opacity="0.42" />
                <stop offset="65%" stop-color="#3d63c9" stop-opacity="0.16" />
                <stop offset="100%" stop-color="#13151c" stop-opacity="0" />
              </radialGradient>
            </defs>
            <circle cx="16" cy="16" r="15" fill="#13151c" stroke="rgba(176, 198, 210, 0.55)" stroke-width="1.4" />
            <path d="M 4.2 24.5 A 13.5 13.5 0 0 1 27.8 24.5 A 14.2 14.2 0 0 1 4.2 24.5 Z" fill="#21382d" fill-opacity="0.72" />
            <circle cx="13.6" cy="18.2" r="9.2" fill="url(#kc-notion-halo)" />
            <circle cx="13.6" cy="18.2" r="5.9" fill="#3259c2" fill-opacity="0.94" stroke="#7d97f4" stroke-width="0.65" stroke-opacity="0.72" />
            <circle cx="16.8" cy="11.2" r="4.7" fill="#dfab2e" fill-opacity="0.93" />
            <circle cx="21.2" cy="13.2" r="2.7" fill="#e28327" fill-opacity="0.86" />
            <circle cx="20.6" cy="18.5" r="3.8" fill="#d94e41" fill-opacity="0.9" />
            <circle cx="9.6" cy="10.2" r="2.5" fill="#efc8d2" fill-opacity="0.92" stroke="#dfab2e" stroke-width="0.95" />
            <circle cx="9.6" cy="10.2" r="1.15" fill="#d94e41" />
            <circle cx="23.0" cy="9.4" r="1.95" fill="#3ca395" stroke="#a8dfd4" stroke-width="0.75" />
            <circle cx="19.4" cy="24.2" r="2.35" fill="#3ca395" fill-opacity="0.92" />
            <circle cx="12.6" cy="24.9" r="1.35" fill="#e28327" />
          </svg>
          <span class="vault-name">{app.workspace?.name ?? "Workspace"}</span>
          <span class="vault-chev"><Icon name="chevron-down" size={12} /></span>
        </button>
        <button class="head-icon" class:on={wsMenuOpen || Boolean(workspaceState.active)}
          onclick={(e) => { e.stopPropagation(); wsMenuOpen = true; void showWorkspaces().finally(() => { wsMenuOpen = false; }); }}
          aria-haspopup="dialog" aria-label="Workspaces"
          title={tipFor(workspaceState.active ? `Workspaces · ${workspaceState.active}` : "Workspaces", "ui.workspace.switch")}
          data-testid="workspaces-menu"><Icon name="columns" size={14} /></button>
      </header>
    {/if}

    <nav class="nav-list" aria-label="Primary" {@attach verticalKeys(".nav-row")}>
      <div class="rail-scroll">
        <div class="quick">
          <button class="head-icon" aria-label={toggleLabel} aria-expanded={wide} title={tipFor(toggleLabel, "ui.sidebar")}
            onclick={(e) => { e.stopPropagation(); if (fullscreen.on) { pointerAway = false; peek = !peek; return; } toggleSidebar(); peek = false; }}
            data-testid="sidebar-toggle"><Icon name="panel-left" size={16} /></button>
          <button class="nav-row search-row" aria-label="Search" title={searchKey ? `Search notes & commands · ${searchKey}` : "Search notes & commands"} onclick={() => openPalette("all")}>
            <Icon name="search" size={17} />
          </button>
          <button class="nav-row new-note" aria-label="New note" title="New note" aria-haspopup="dialog" onclick={() => void askNewNote()}>
            <Icon name="file-plus" size={17} />
          </button>
        </div>
        <div class="nav-apps" data-testid="apps">
          {#each nav.visible as a (a.key)}
            {@const active = isAppActive(a)}
            <button class="nav-row app" class:active class:open={Boolean(openAppId(a))} aria-current={active ? "page" : undefined}
              aria-label={a.title} title={a.command ? tipFor(a.title, a.command) : a.title}
              data-app-id={a.key === "home" ? "today" : a.ids[0] ?? a.key} data-testid={`nav-${a.key}`}
              aria-keyshortcuts="Shift+F10" onkeydown={e => onAppMenu(e, a)}
              onclick={() => launchApp(a)} oncontextmenu={e => onAppMenu(e, a)}>
              <Icon name={a.icon} size={17}/>
            </button>
          {/each}
        </div>
        <button class="nav-row" aria-label="Open file explorer" title="Open file explorer" onclick={browseFiles}><Icon name="files" size={16}/></button>
        {#if collapsed}
          {@render pins(true)}
          {#if showPanes}
            <div class="panes-mini" role="group" aria-label={wide && panesOpen ? "Tab shortcuts" : "Open tabs"} {@attach verticalKeys(".pane-mini-btn")}>
              {#each openPanes as t (t.id)}
                {@const icon = sidebarIcon()}
                {@const customIcon = icon.read(t.path)}
                <button {@attach icon.observe} type="button" class="pane-mini-btn" tabindex={wide && panesOpen ? -1 : 0} class:active={t.id === tabs.active} aria-current={t.id === tabs.active ? "page" : undefined} data-tab-id={t.id}
                  title={t.tip} aria-label={t.title} onclick={() => activate(t.id)} oncontextmenu={(e) => onPaneMenu(e, t)}>
                  {#if customIcon}<span class="fav-glyph">{customIcon}</span>{:else}<Icon name={t.icon} size={14} />{/if}
                </button>
              {/each}
            </div>
          {/if}
        {/if}
      </div>
      <div class="side-foot">
        <button class="nav-row tool-launcher" aria-label="More tools" aria-haspopup="menu" aria-expanded={!!menu?.filter} title="More tools" onclick={moreTools} onkeydown={menuButtonKey}>
          <Icon name="grid" size={17}/>
          {#if notificationsInbox.totalBadgeCount > 0}<span class="nav-badge">{notificationsInbox.totalBadgeCount > 99 ? "99+" : notificationsInbox.totalBadgeCount}</span>{/if}
        </button>
        <button class="nav-row foot-btn" aria-label="Trash" title="Trash" onclick={() => (trashOpen = true)}><Icon name="trash" size={15} /></button>
        <button class="nav-row foot-btn" class:active={tabs.active === "settings"} aria-current={tabs.active === "settings" ? "page" : undefined} aria-label="Settings" title={tipFor("Settings", "ui.settings")}
          data-tab-id={settingsOpen && tabs.layout === "vertical" ? "settings" : undefined}
          aria-keyshortcuts={settingsOpen ? "Shift+F10" : undefined} onkeydown={settingsMenu} oncontextmenu={settingsMenu}
          onauxclick={e => { if (settingsOpen && e.button === 1) closeTab("settings"); }}
          onclick={() => open({ kind: "settings" })}><Icon name="settings" size={15} /></button>
      </div>
    </nav>

    <div class="collections">
    {#if !collapsed}{@render pins(false)}{/if}
    {#if wide && showPanes}
      <section class="panes-sec" aria-label="Open tabs" data-testid="open-tabs">
        <div class="sec-row panes-head">
          <button type="button" class="panes-toggle" onclick={() => toggleSection("open")} aria-expanded={panesOpen}>
            <span class="sec-label">Open</span>
            <span class="panes-count">{openPanes.length}</span>
            <span class="sec-chev" class:open={panesOpen}><Icon name="chevron" size={11} /></span>
          </button>
          {#if mainGroups.length > 1}
            <span class="panes-head-actions">
              <button type="button" class="sec-btn" title="Unsplit" aria-label="Unsplit" onclick={() => unsplit("main")}><Icon name="maximize" size={11} /></button>
            </span>
          {/if}
        </div>
        {#if panesOpen}
          <div class="panes-list" {@attach verticalKeys(".pane-main")}>
            {#each openPanes as t (t.id)}
              {@const icon = sidebarIcon()}
              {@const customIcon = icon.read(t.path)}
              {@const paneActive = t.id === tabs.active}
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <div class="pane-row" class:active={paneActive} class:split-shown={t.shown && !paneActive}
                onmousedown={(e) => { if (e.button === 1) e.preventDefault(); }}
                onauxclick={(e) => { if (e.button === 1) { e.preventDefault(); closeTab(t.id); } }}
                oncontextmenu={(e) => onPaneMenu(e, t)}>
                <button {@attach icon.observe} type="button" class="pane-main" data-tab-id={t.id} aria-current={paneActive ? "page" : undefined}
                  onclick={() => activate(t.id)} title={t.tip}>
                  <span class="nav-left">
                    {#if customIcon}<span class="fav-glyph">{customIcon}</span>{:else}<Icon name={t.icon} size={13} />{/if}
                    <span class="trunc pane-title">{t.title}</span>
                    {#if t.hint}<span class="pane-hint">{t.hint}</span>{/if}<!-- two tabs of one name say which folder -->
                  </span>
                </button>
                <button type="button" class="pane-close" aria-label="Close {t.title}" title="Close tab"
                  onclick={(e) => { e.stopPropagation(); closeTab(t.id); }}>
                  <Icon name="close" size={11} />
                </button>
              </div>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    {#if favorites.visible.length > 0}
      <section class="fav-sec" aria-label="Favorites">
        <button class="sec-toggle" onclick={() => toggleSection("favorites")} aria-expanded={favOpen}>
          <span class="sec-label">Favorites</span>
          <span class="sec-chev" class:open={favOpen}><Icon name="chevron" size={11} /></span>
        </button>
        {#if favOpen}
          <div class="fav-list" {@attach verticalKeys(".fav-row")}>
            {#each favorites.visible as b, idx (`${idx}:${bookmarkDetail(b)}`)}
              {@const icon = sidebarIcon()}
              {@const customIcon = b.target.kind === "file" ? icon.read(b.target.path) : null}
              {@const favActive = b.target.kind === "file" && context.active?.path === b.target.path}
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <div class="fav-item" ondragover={(e) => { if (draggedFavorite) e.preventDefault(); }} ondrop={(e) => dropFavorite(e, b)}><button {@attach icon.observe} class="nav-row fav-row" draggable="true" ondragstart={(e) => { draggedFavorite = b; e.dataTransfer?.setData("text/plain", bookmarkTitle(b)); }} ondragend={() => { draggedFavorite = null; }} class:active={favActive} onclick={() => void openBookmark(b)} oncontextmenu={(e) => onFavMenu(e, b)} title={bookmarkDetail(b)}>
                <span class="nav-left">
                  {#if customIcon}<span class="fav-glyph">{customIcon}</span>{:else}<Icon name={bookmarkIcon(b)} size={14} />{/if}
                  <span class="trunc">{bookmarkTitle(b)}</span>
                </span>
              </button><button type="button" class="fav-options" aria-label="Options for {bookmarkTitle(b)}" aria-haspopup="menu" onkeydown={menuButtonKey} onclick={(e) => onFavMenu(e, b, true)}><Icon name="more" size={14} /></button></div>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    <div class="sec-row tree-head">
      <button type="button" class="files-toggle" aria-expanded={pagesOpen} aria-controls="sidebar-files" onclick={() => toggleSection("pages")}>
        <span class="sec-chev" class:open={pagesOpen}><Icon name="chevron" size={11}/></span><span class="sec-label">Files</span>
      </button>
      <div class="file-actions" role="group" aria-label="File actions">
        <button class="sec-btn" title={creationDir ? `New folder in ${creationDir}/` : "New folder"} aria-label="New folder" onclick={() => newFolder(creationDir)}><Icon name="folder-plus" size={15} /></button>
        {#if currentFile && !currentInView}<button class="sec-btn" title="Reveal current file" aria-label="Reveal current file" onclick={revealCurrent}><Icon name="folder-tree" size={15} /></button>{/if}
        <button class="sec-btn file-options" class:on={treeView.showAll || menu?.trigger?.classList.contains("file-options")} title="File options" aria-label="File options" aria-haspopup="menu"
          aria-expanded={menu?.trigger?.classList.contains("file-options") ?? false} onkeydown={menuButtonKey} onclick={fileOptions}><Icon name="more" size={15} /></button>
      </div>
    </div>

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="tree-scroll" id="sidebar-files" hidden={!pagesOpen} bind:this={treeScroller} class:drop-root={dropDir === ""} oncontextmenu={onContext} onkeydown={onTreeKey}
      ondragstart={onDragStart} ondragover={onDragOver} ondragleave={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) dropDir = null; }} ondrop={onDrop} ondragend={() => (dropDir = null)}>
      {#if error}<p class="err-msg">{error}</p>{/if}
      {#if started}
        <FileTree visible={treeVisible} highlight={context.active?.kind === "explorer" || (!!context.active?.path && !navAppIds.has(tabs.active ?? ""))} bind:this={tree} {roots} {version} {sort} scroller={treeScroller} />
      {/if}
    </div>
    </div>

    {#if !collapsed}
      <!-- A focusable separator with a current value is a window splitter (WAI-ARIA). -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div class="edge" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Resize sidebar"
        aria-valuemin={sidebarSize.min} aria-valuemax={sidebarSize.max} aria-valuenow={tabs.sidebar.width}
        aria-valuetext="{tabs.sidebar.width} pixels" title="Drag or use Left and Right to resize. Double-click or press Enter to reset."
        onkeydown={resizeKey} onpointerdown={resize} ondblclick={() => setSidebarWidth(sidebarSize.initial)}></div>
    {/if}
  </aside>
  {#if hint}
    <span class="rail-hint" style:top="{hint.top}px" style:left="{hint.left}px" aria-hidden="true">{hint.title}</span>
  {/if}
</div>

{#if menu}<ContextMenu {...menu} onclose={() => (menu = null)} />{/if}
{#if dialog}<InputDialog title={dialog.title} value={dialog.value} hint={dialog.hint} ok={dialog.ok} confirm={dialog.confirm}
  onsubmit={(v) => { const d = dialog!; dialog = null; d.submit(v); }}
  oncancel={() => { const path = dialog?.returnPath; dialog = null; if (path) tree?.refocus(path); }} />{/if}
{#if trashOpen}<TrashModal onclose={() => (trashOpen = false)} />{/if}

<style>
  .notion-slot { flex: none; position: relative; align-self: stretch; min-height: 0; overflow: visible; z-index: 30; --sb-collapsed-w: var(--rail-w); }
  .notion-sidebar {
    position: absolute; inset: 0 auto 0 0; width: var(--sb-collapsed-w);
    background: var(--bg-side, var(--bg-alt)); border-right: 1px solid var(--border);
    display: flex; flex-direction: column; font-size: calc(13.5px * var(--ui-scale, 1));
    user-select: none; min-height: 0; z-index: 30; transition: box-shadow .16s ease;
  }
  .notion-sidebar:not(.wide) .collections { display: none; }
  .notion-sidebar.peek { border-right-color: var(--border-strong); box-shadow: var(--shadow-pop); z-index: 60; }
  .vault-head { display: flex; align-items: center; justify-content: space-between; gap: 4px; padding: 0 3px 6px; flex: none; }
  .vault-btn { flex: 1; min-width: 0; display: inline-flex; align-items: center; gap: 9px; min-height: 36px; padding: 3px 4px; margin-left: -4px; border-radius: var(--radius); font-weight: 650; font-size: calc(14px * var(--ui-scale, 1)); letter-spacing: -0.01em; color: var(--heading); text-align: left; }
  .vault-btn:hover { background: var(--bg-hover); }
  .brand-emblem { flex: none; width: 18px; height: 18px; }
  .vault-name { font: 600 calc(18px * var(--ui-scale, 1))/1.3 var(--journal-serif); color: var(--heading); letter-spacing: -.025em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .vault-chev { display: inline-flex; flex: none; color: var(--text-muted); }
  .head-icon { flex: none; width: 27px; height: 30px; border-radius: var(--radius-sm); display: grid; place-items: center; color: var(--text-muted); }
  .head-icon:hover, .head-icon.on { background: var(--bg-hover); color: var(--text); }
  /* The rail shares a single keyboard order, independent of theme and density. */
  .notion-sidebar.wide { padding: 6px 7px 10px calc(var(--rail-w) + 8px); container: sidebar / inline-size; }
  .wide .collections { display: flex; flex-direction: column; min-height: 0; flex: 1; overflow-y: auto; scrollbar-width: thin; }
  .rail-hint { position: fixed; z-index: 62; transform: translateY(-50%); pointer-events: none; max-width: min(320px, 42vw);
    padding: 5px 9px; color: var(--text); background: var(--bg-elev); border: 1px solid var(--border-strong); border-radius: var(--radius-sm);
    box-shadow: var(--shadow-card); font: 500 calc(12px * var(--ui-scale, 1))/1.4 var(--font-ui); overflow-wrap: anywhere; }
  @media print { .rail-hint { display: none; } }
  .wide .tree-scroll { min-height: 100px; }
  /* The drawer can change width without moving the rail or scrolling its footer. */
  .nav-list, .rail-scroll, .quick, .nav-apps, .side-foot {
    display: flex; flex-direction: column; align-items: center; flex: none; gap: 4px;
  }
  .nav-list {
    position: absolute; inset: 0 auto 0 0; width: var(--sb-collapsed-w);
    padding-block: 8px; border-right: 1px solid var(--border); gap: 8px;
    background: color-mix(in srgb, var(--bg-side) 93%, var(--text)); overflow-y: auto; scrollbar-width: none;
  }
  .rail-scroll { width: 100%; flex: 1; min-height: var(--action-h); overflow-y: auto; scrollbar-width: none; }
  .quick { padding-bottom: 8px; border-bottom: 1px solid var(--border-strong); margin-bottom: 4px; }
  .quick .head-icon { width: 32px; height: var(--action-h); }
  .nav-apps { width: 100%; }
  .nav-apps:empty { display: none; }
  .side-foot { border-top: 1px solid var(--border); padding-top: 8px; }
  .nav-list .nav-row { width: 32px; min-height: var(--action-h); padding: 0; justify-content: center; border-radius: var(--radius); }
  .nav-list .nav-row.active { position: relative; color: var(--accent-strong); background: var(--accent-soft); }
  .nav-list .nav-row.active::before { content: ""; position: absolute; width: 3px; height: 14px; left: -5px; border-radius: 3px; background: currentColor; }
  .nav-list .nav-row:focus-visible, .nav-list .nav-row[aria-expanded="true"] { color: var(--heading); background: var(--bg-hover); }
  @media (forced-colors: active) { .nav-list .nav-row.active { box-shadow: none; border: 2px solid Highlight; } }
  .nav-row { display: flex; align-items: center; justify-content: space-between; flex: none; gap: 6px; width: 100%; min-height: 34px; padding: 5px 10px; border-radius: var(--radius); color: var(--text-muted); font-size: calc(13px * var(--ui-scale, 1)); text-align: left; transition: background .1s, color .1s; }
  .nav-row:hover { background: var(--bg-hover); color: var(--text); }
  .nav-row.active { background: var(--accent-soft, var(--bg-active)); color: var(--heading); font-weight: 500; }
  .nav-left { min-width: 0; display: inline-flex; align-items: center; gap: 9px; }
  .nav-left > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nav-left :global(.icon) { color: var(--text-muted); flex: none; }
  .nav-row:hover .nav-left :global(.icon), .nav-row.active .nav-left :global(.icon) { color: currentColor; }
  .trunc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tool-launcher { position: relative; }
  .nav-badge {
    position: absolute; inset: 0 0 auto auto; border-radius: 999px; padding: 0 3px;
    background: var(--accent); color: var(--accent-fg); font: 600 10px/1.35 var(--font-ui);
  }
  .pins-sec, .panes-sec, .fav-sec { display: flex; flex-direction: column; gap: 2px; margin-bottom: 8px; flex: none; }
  .pins-sec.compact, .panes-mini { align-items: center; width: 100%; border-top: 1px solid var(--border); padding-top: 6px; margin-bottom: 6px; }
  .pins-list { max-height: 112px; overflow-y: auto; scrollbar-width: none; display: flex; flex-direction: column; gap: 1px; }
  .compact .pins-list { align-items: center; width: 100%; max-height: none; }
  .pin-row { display: flex; align-items: center; gap: 2px; width: 100%; padding: 1px 4px 1px 8px; border-radius: 6px; color: var(--text-muted); transition: background .1s, color .1s; }
  .compact .pin-row { padding: 0; justify-content: center; }
  .pin-row:hover { background: var(--bg-hover); color: var(--text); }
  .pin { flex: 1; min-width: 0; display: inline-flex; align-items: center; gap: 7px; padding: 3px 0; font-size: calc(12.5px * var(--ui-scale, 1)); color: inherit; text-align: left; }
  .compact .pin { flex: none; width: 32px; height: 28px; justify-content: center; border-radius: 6px; }
  .pin.active { color: var(--accent); font-weight: 500; }
  .pin-row:has(.pin.active) { background: var(--accent-soft, var(--bg-active)); }
  .pin.resting { opacity: .65; }
  .pin.resting:hover { opacity: 1; }
  :is(.pin-row, .pane-row):is(:hover, :focus-within) .pane-close { opacity: 1; }
  .panes-head { gap: 4px; }
  .panes-toggle { display: inline-flex; align-items: center; gap: 6px; padding: 0; color: var(--text-faint); }
  .panes-toggle:hover .sec-chev { opacity: 1; }
  .panes-head-actions { display: inline-flex; align-items: center; gap: 4px; }
  .panes-count { font-size: calc(10px * var(--ui-scale, 1)); font-weight: 600; padding: 0 5px; border-radius: 999px; background: var(--bg-hover); color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .panes-mini { display: flex; flex-direction: column; align-items: center; gap: 2px; flex: none; }
  .pane-mini-btn { width: 32px; height: 28px; border-radius: 6px; display: grid; place-items: center; color: var(--text-muted); flex: none; }
  .pane-mini-btn:hover { background: var(--bg-hover); color: var(--text); }
  .pane-mini-btn.active { background: var(--accent-soft); color: var(--accent); }
  .pane-row { display: flex; align-items: center; gap: 2px; width: 100%; padding: 1px 4px 1px 8px; border-radius: 6px; color: var(--text-muted); transition: background .1s, color .1s; }
  .pane-row:hover { background: var(--bg-hover); color: var(--text); }
  .pane-row.active { background: var(--accent-soft, var(--bg-active)); color: var(--heading); font-weight: 500; }
  .pane-row.split-shown { background: var(--bg-hover); color: var(--text); }
  .pane-hint { flex: none; max-width: 42%; overflow: hidden; text-overflow: ellipsis; color: var(--text-faint); font-size: .88em; }
  .pane-main { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 3px 0; font-size: calc(12.5px * var(--ui-scale, 1)); color: inherit; text-align: left; }
  .pane-row:hover .nav-left :global(.icon), .pane-row.active .nav-left :global(.icon) { color: currentColor; }
  .panes-list { max-height: 160px; overflow-y: auto; scrollbar-width: none; display: flex; flex-direction: column; gap: 1px; }
  .fav-item { display: flex; align-items: center; min-width: 0; border-radius: var(--radius); }
  .fav-row { flex: 1; min-width: 0; }
  .fav-options { flex: none; width: 24px; height: 24px; display: grid; place-items: center; border-radius: var(--radius-sm); color: var(--text-muted); opacity: 0; }
  .fav-item:hover .fav-options, .fav-item:focus-within .fav-options { opacity: 1; }
  .fav-options:hover, .fav-options:focus-visible { background: var(--bg-hover); }
  .fav-list { max-height: 136px; overflow-y: auto; scrollbar-width: none; display: flex; flex-direction: column; gap: 1px; }
  .pane-close { flex: none; width: 24px; height: 24px; border-radius: var(--radius-sm); display: grid; place-items: center; color: var(--text-muted); opacity: 0; transition: opacity .1s, background .1s, color .1s; }
  .pane-close:focus-visible { opacity: 1; }
  .pane-close:hover { background: var(--bg-active); color: var(--text); }
  .fav-glyph { width: 14px; text-align: center; font-size: 13px; line-height: 1; flex: none; }
  .sec-toggle, .sec-row { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 5px 8px 3px; }
  .sec-label { font-size: calc(10.5px * var(--ui-scale, 1)); font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-faint); }
  .sec-chev { display: inline-flex; color: var(--text-faint); opacity: .8; transition: transform .12s, opacity .12s; }
  .sec-chev.open { transform: rotate(90deg); }
  .sec-toggle:hover .sec-chev { opacity: 1; }
  .sec-btn { width: 24px; height: 24px; border-radius: var(--radius-sm); display: grid; place-items: center; color: var(--text-muted); }
  .sec-btn:hover, .sec-btn.on { background: var(--bg-hover); color: var(--text); }
  .tree-head { flex: none; gap: 4px; padding: 1px 2px 6px; }
  .files-toggle { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 4px; border-radius: var(--radius-sm); }
  .files-toggle .sec-label { color: var(--text-muted); }
  .files-toggle:hover { background: var(--bg-hover); }
  .file-actions { display: inline-flex; align-items: center; justify-content: flex-end; gap: 2px; flex: none; }
  .file-actions .sec-btn:disabled { background: transparent; opacity: .42; color: var(--text-muted); }
  .notion-sidebar button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  :global(html.compact-navigation:not(.phone)) .nav-list .nav-row { min-height: var(--control-h); }
  @media (any-pointer: coarse) {
    .notion-sidebar .nav-list :is(.head-icon, .nav-row) { width: 36px; min-height: 40px; }
  }
  :global(html.compact-navigation:not(.phone)) .wide .fav-row { padding-block: 2px; min-height: 26px; }
  @container sidebar (max-width: 219px) {
    .tree-head { flex-wrap: wrap; row-gap: 2px; }
    .file-actions { margin-inline-start: auto; }
    .vault-btn { gap: 5px; }
    .vault-name { font-size: calc(15px * var(--ui-scale, 1)); }
  }
  @container sidebar (max-width: 165px) { .wide .brand-emblem { display: none; } }
  .tree-scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; padding: 1px 0 8px; }
  .tree-scroll.drop-root { box-shadow: inset 0 0 0 1px var(--accent); border-radius: 6px; }
  .tree-scroll :global(.row.drop-into) { box-shadow: inset 0 0 0 1px var(--accent); background: var(--bg-hover); }
  .err-msg { margin: 0; padding: 6px 8px; font-size: 12px; color: var(--red); }
  .edge { position: absolute; top: 0; bottom: 0; right: -3px; width: 6px; cursor: col-resize; z-index: 2; touch-action: none; }
  .edge:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  @media (hover: none) { .pane-close, .fav-options { opacity: 1; } }
  .edge:hover { background: linear-gradient(to right, transparent 2px, color-mix(in srgb, var(--accent) 45%, transparent) 2px 4px, transparent 4px); transition: background .12s .25s; }
</style>
