// Seven settings categories and an About page. Server tools stay in Advanced.
import type { IconName } from "./panes";
import { keyText } from "./keys";
import type { BuiltinId } from "./builtin-plugins";

export type PageId =
  | "appearance"
  | "writing"
  | "calendar"
  | "files"
  | "papers"
  | "keyboard"
  | "plugins"
  | "about";

export type Panel =
  | "about" | "device" | "display" | "apps" | "snippets" | "keys" | "plugins"
  | "scripts" | "drafts" | "openwith" | "capturekey" | "server" | "agents" | "templates" | "file"
  | "libraries" | "webdata" | "vaultssync" | "vaults" | "syncconflicts" | "signins";

export type Group = "workspace" | "extensions" | "help";
export const GROUPS: { id: Group; title: string }[] = [
  { id: "workspace", title: "Workspace" },
  { id: "extensions", title: "Extensions" },
  { id: "help", title: "Help" },
];

export interface NextRung {
  label: string;
  why: string;
  run: string;
}

export interface PageDef {
  id: PageId;
  title: string;
  group: Group;
  icon: IconName;
  blurb: string;
  fields: string[];
  advancedFields?: string[];
  advancedLabel?: string;
  features: string[];
  panels?: Panel[];
  next?: NextRung[];
  only?: SettingsHost[];
  plugin?: BuiltinId;
}

export type SettingsHost = "app" | "bridged" | "phone" | "browser";
export function hostOf(where: { server: boolean; phone: boolean; path: string }): SettingsHost {
  if (where.phone) return "phone";
  if (where.path.startsWith("/remote/")) return "bridged";
  return where.server ? "browser" : "app";
}

export const PAGES: PageDef[] = [
  {
    id: "appearance",
    title: "Appearance",
    group: "workspace",
    icon: "sun",
    blurb: keyText("Theme, accent palette, typography, and reading measure."),
    fields: ["ui.font_size", "ui.contrast"],
    advancedLabel: "Display, reading and navigation",
    advancedFields: [
      "ui.tabs", "ui.shape", "ui.one_tab", "ui.new_tabs_first", "ui.restore_layout", "ui.tab_preview", "ui.tab_switcher",
      "ui.theme", "ui.palette", "ui.palette_dark", "ui.accent", "ui.obsidian_theme",
      "editor.prose_font", "editor.prose_font_size", "editor.prose_line_height", "editor.prose_width",
      "editor.inline_title", "editor.code_font", "editor.code_font_size",
      "ui.ui_font", "ui.motion", "ui.notices", "ui.eink", "ui.eink_refresh", "ui.gpu_rendering",
      "ui.share_place", "ui.sleep_after_min", "ui.awake_tabs",
    ],
    features: ["ui.customizeSidebar", "ui.zoomIn", "ui.zoomOut", "ui.zoomReset", "ui.resetLayout"],
    panels: ["device", "display", "snippets"],
    next: [{ label: "Custom CSS snippet", why: "Restyle any element in .kandinsky/snippets/.", run: "settings.newSnippet" }],
  },
  {
    id: "writing",
    title: "Editor & Notes",
    group: "workspace",
    icon: "edit",
    blurb: "Markdown writing behavior, links, citations, properties, templates, math preview, and focus mode.",
    fields: [
      "vim", "editor.vim_keys", "editor.vim_clipboard", "editor.floating_toolbar", "editor.rich_paste", "editor.format_bar", "editor.math_preview", "editor.link_preview",
      "editor.task_chips",
      "editor.properties", "editor.link_completion",
      "editor.slash_menu", "editor.fold_headings", "editor.typewriter",
      "editor.backlinks", "editor.attachment_folder", "editor.date_names", "editor.date_format",
      "editor.autosave_code", "editor.code_bar", "editor.git_gutter", "editor.line_numbers",
      "editor.wrap_code", "editor.indent_guides", "editor.minimap", "editor.breadcrumbs",
      "notes.*",
    ],
    advancedLabel: "Task suggestions, properties and Markdown options",
    advancedFields: [
      "editor.task_suggest", "editor.task_short_forms", "editor.properties_spec", "editor.citation_completion",
      "editor.heading_renames", "editor.live", "editor.strict_line_breaks", "player.*",
    ],
    features: ["ui.vim", "ui.new", "ui.note.new", "ui.outline", "ui.graph"],
    panels: ["templates"],
  },
  {
    id: "calendar",
    title: "Calendar & Daily Notes",
    group: "workspace",
    icon: "calendar",
    blurb: "Week start, default calendar view, standalone events folder, local ICS feeds, reminders, and Daily Note templates.",
    fields: [
      "calendar.*", "home", "focus", "log_dir", "log_folders", "log_template",
      "notifications.calendar_reminders",
    ],
    advancedLabel: "Activity tracking",
    advancedFields: ["activity.*"],
    features: ["ui.calendar", "ui.today", "ui.capture", "ui.focusFile"],
    next: [{ label: "Edit Home layout", why: "Rearrange blocks and columns on your Home dashboard.", run: "settings.editHome" }],
  },
  {
    id: "files",
    title: "Files & Links",
    group: "workspace",
    icon: "files",
    blurb: "Folders, excluded paths, search indexing, web links, and default file openers.",
    fields: ["ignore", "editor.index_exclude", "files.*", "web.*"],
    features: ["ui.files", "ui.explorer", "ui.quickOpen", "ui.search", "ui.vault", "ui.import", "ui.recovery"],
    panels: ["libraries", "webdata", "vaultssync", "syncconflicts", "openwith"],
  },
  {
    id: "papers",
    title: "PDF & Citations",
    group: "workspace",
    icon: "library",
    blurb: "PDF viewer preferences, handwriting/drawing canvas options, and academic LaTeX helpers.",
    fields: ["pdf.*", "draw.*", "latex.*"],
    features: ["ui.library", "ui.drawing"],
  },
  {
    id: "keyboard",
    title: "Shortcuts",
    group: "workspace",
    icon: "command",
    blurb: "Customize shortcuts across the workspace and Quick Capture global hotkey.",
    fields: [],
    features: ["ui.commands"],
    panels: ["keys", "capturekey"],
  },
  {
    id: "plugins",
    title: "Extensions",
    group: "extensions",
    icon: "plugin",
    blurb: "Choose which tools to use in this vault.",
    fields: ["developer_mode"],
    advancedFields: ["desktop.*", "terminal.*", "automation.*", "lsp.*", "notifications.*"],
    features: [],
    panels: ["plugins", "apps", "server", "agents", "scripts", "drafts", "file", "signins"],
  },
  {
    id: "about",
    title: "About & feedback",
    group: "help",
    icon: "globe",
    blurb: "Copy the version and build, report a bug, give feedback, or check for Windows updates and automatic downloads.",
    fields: [],
    features: [],
    panels: ["about"],
  },
];

const DEV_WRITING_FIELDS = new Set([
  "vim",
  "editor.vim_keys",
  "editor.vim_clipboard",
  "editor.autosave_code",
  "editor.code_bar",
  "editor.git_gutter",
  "editor.line_numbers",
  "editor.wrap_code",
  "editor.indent_guides",
  "editor.minimap",
  "editor.breadcrumbs",
]);
const DEV_ADVANCED_PREFIXES = ["terminal.", "lsp.", "automation."];
const DEV_PANELS = new Set<Panel>(["server", "agents", "scripts", "drafts", "file", "vaultssync", "vaults", "signins"]);
const DEV_FEATURES = new Set(["ui.vim"]);

export function isDevSettingField(path: string): boolean {
  return DEV_WRITING_FIELDS.has(path) || DEV_ADVANCED_PREFIXES.some((pre) => path.startsWith(pre));
}
export function isDevSettingPanel(panel: Panel): boolean {
  return DEV_PANELS.has(panel);
}
export function isDevSettingFeature(id: string): boolean {
  return DEV_FEATURES.has(id);
}

export const HIDDEN = new Set([
  "ui.side_panel", // Kept in older vaults. Side tools always use a dock pane.
  "ui.css_snippets_off", "ui.apps_order", "ui.apps_hidden", "ui.libraries", "plugins.off", "plugins.opt_in", "files.open_with",
  "automation.background",
  "plugins.oidc_issuer", "plugins.oidc_client_id", "plugins.oidc_redirect",
  "latex.snippets", "latex.snippets_file", "latex.variables_file",
]);

export interface Placed {
  page: string;
  title: string;
  group: Group;
  icon: IconName;
  blurb: string;
  fields: string[];
  advancedFields: string[];
  plugin?: BuiltinId;
}

export function placeFields(leaves: string[], host: SettingsHost = "app"): Placed[] {
  const shown = PAGES.filter((p) => !p.only || p.only.includes(host));
  const placed: Placed[] = shown.map((p) => ({
    page: p.id,
    title: p.title,
    group: p.group,
    icon: p.icon,
    blurb: p.blurb,
    fields: [],
    advancedFields: [],
    plugin: p.plugin,
  }));
  const byId = new Map(placed.map((p) => [p.page, p]));
  const taken = new Set<string>();

  const claim = (list: string[], specs: string[] | undefined) => {
    for (const f of specs ?? []) {
      if (f.endsWith(".*")) {
        const pre = f.slice(0, -1);
        for (const l of leaves) {
          if (l.startsWith(pre) && !taken.has(l) && !HIDDEN.has(l) && !(specs ?? []).includes(l)) {
            list.push(l);
            taken.add(l);
          }
        }
      } else if (leaves.includes(f) && !taken.has(f) && !HIDDEN.has(f)) {
        list.push(f);
        taken.add(f);
      }
    }
  };

  for (const def of shown) {
    const out = byId.get(def.id)!;
    claim(out.fields, def.fields);
    claim(out.advancedFields, def.advancedFields);
  }
  const extPage = byId.get("plugins");
  for (const l of leaves) {
    if (taken.has(l) || HIDDEN.has(l)) continue;
    extPage?.advancedFields.push(l);
    taken.add(l);
  }
  return placed;
}

export const pageDef = (id: string) => PAGES.find((p) => p.id === id);

/** Earlier page ids, mapped to the page that now holds their fields, so saved links and blocks still open. */
export const PAGE_ALIASES: Record<string, PageId> = {
  overview: "appearance",
  today: "calendar",
  editor: "writing",
  code: "writing",
  shortcuts: "keyboard",
  web: "files",
  vaults: "files",
  libraries: "files",
  draw: "papers",
  drawing: "papers",
  latex: "papers",
  extensions: "plugins",
  signins: "plugins",
  terminal: "plugins",
  desktop: "plugins",
  automation: "plugins",
  server: "plugins",
  agents: "plugins",
  // its fields are split now; the settings-file panel it was known for is on Extensions
  advanced: "plugins",
};
/** The current page for `id`; ids that are not aliases (current pages, `plugin:…`, `accounts`) pass through. */
export const canonicalPage = (id: string): string => PAGE_ALIASES[id] ?? id;
export type StringKind = "colour" | "folder" | "file" | "plain";
export function stringKind(path: string): StringKind {
  const key = path.split(".").pop() ?? "";
  if (/(^|_)(accent|colou?r)$/.test(key)) return "colour";
  if (/(^|_)(dir|folder)$/.test(key)) return "folder";
  if (/(^|_)(file|home|focus|bib|path|spec)$/.test(key)) return "file";
  return "plain";
}
