// Compatibility describes individual workflows. Never infer usage from an installed manifest.
export type ObsidianBridge =
  | { kind: "plugin"; targetId: string; summary: string; recommended?: boolean }
  | { kind: "related"; reason: "builtin" | "review"; summary: string; settingsPage?: string };

export const OBSIDIAN_BRIDGE: Record<string, ObsidianBridge> = {

  "templater-obsidian": {
    kind: "plugin",
    targetId: "templater",
    recommended: true,
    summary: "Folder rules, core placeholders and common tp.file and tp.date expressions. Script execution is a separate opt-in.",
  },
  "dataview": {
    kind: "plugin",
    targetId: "dataview",
    recommended: true,
    summary: "Supports common TABLE, LIST and TASK queries. DataviewJS is off by default. Review custom functions and scripts.",
  },
  "obsidian-latex-suite": {
    kind: "plugin",
    targetId: "snippets",
    recommended: true,
    summary: "Related features in Kandinsky's Snippets plugin (natively reads Obsidian LaTeX Suite snippet files plus built-in math shortcuts).",
  },
  "obsidian-paste-image-rename": {
    kind: "plugin",
    targetId: "paste-image-rename",
    recommended: true,
    summary: "Related features in Kandinsky's Paste Image Rename plugin (saves pasted/dropped images into attachments/ named after the note).",
  },
  "pseudocode-in-obs": {
    kind: "plugin",
    targetId: "pseudocode",
    recommended: true,
    summary: "Related features in Kandinsky's Pseudocode Algorithms plugin (renders ```pseudo and ```pseudocode LaTeX blocks with math).",
  },
  "tag-wrangler": {
    kind: "plugin",
    targetId: "tag-wrangler",
    recommended: true,
    summary: "Related features in Kandinsky's Tag Wrangler & Tactician plugin (hierarchical tag browser, filter, and bulk tag rename/merge).",
  },
  "tag-tactician": {
    kind: "plugin",
    targetId: "tag-wrangler",
    recommended: true,
    summary: "Related features in Kandinsky's Tag Wrangler & Tactician plugin (tag hierarchy, counts, and multi-note tag management).",
  },
  "folder-notes": {
    kind: "plugin",
    targetId: "folder-notes",
    recommended: true,
    summary: "Related features in Kandinsky's Folder Notes & Genkan plugin (opens/creates folder overview notes and renders folder card grids).",
  },
  "genkan": {
    kind: "plugin",
    targetId: "folder-notes",
    recommended: true,
    summary: "Related features in Kandinsky's Folder Notes & Genkan plugin (renders Genkan-style subfolder and child-note MOC cards).",
  },
  "obsidian-footnotes": {
    kind: "plugin",
    targetId: "footnotes",
    recommended: true,
    summary: "Related features in Kandinsky's Footnotes & FakeLink plugin (Alt+Shift+F numbered [^n] footnotes and hover previews).",
  },
  "fakelink": {
    kind: "plugin",
    targetId: "footnotes",
    recommended: true,
    summary: "Related features in Kandinsky's Footnotes & FakeLink plugin (highlights [placeholder] links and converts them to [[wikilinks]]).",
  },
  "external-attachments": {
    kind: "plugin",
    targetId: "external-files",
    recommended: true,
    summary: "Related features in Kandinsky's External Attachments & Embeds plugin (links and opens external files in your cloud folder).",
  },
  "external-file-embed-and-link": {
    kind: "plugin",
    targetId: "external-files",
    recommended: false,
    summary: "Related features in Kandinsky's External Attachments & Embeds plugin (embeds external file cards and opens them natively).",
  },
  "obsidian-pandoc": {
    kind: "plugin",
    targetId: "export",
    recommended: false,
    summary: "Related features in Kandinsky's Export plugin (built-in Typst PDF plus Pandoc / LaTeX export).",
  },
  "obsidian-enhancing-export": {
    kind: "plugin",
    targetId: "export",
    recommended: false,
    summary: "Related features in Kandinsky's Export plugin (PDF, Word, HTML, and LaTeX export).",
  },
  "calendar": {
    kind: "plugin",
    targetId: "today",
    recommended: false,
    summary: "Related features in Kandinsky's Today & Calendar plugins.",
  },
  "periodic-notes": {
    kind: "plugin",
    targetId: "today",
    recommended: false,
    summary: "Related features in Kandinsky's Today plugin and Home & Today daily logs.",
  },
  "better-word-count": {
    kind: "related",
    reason: "builtin",
    summary: "Live word and character count is built into the status bar.",
  },


  "homepage": {
    kind: "related",
    reason: "builtin",
    settingsPage: "today",
    summary: "Available in Kandinsky (Settings → Home & Today).",
  },
  "obsidian-zotero-desktop-connector": {
    kind: "related",
    reason: "builtin",
    settingsPage: "papers",
    summary: "Available in Kandinsky (Library, refs.bib, Zotero Connector, PDFs, and \\cite / [[citekey]]).",
  },
  "pdf-plus": {
    kind: "related",
    reason: "builtin",
    settingsPage: "papers",
    summary: "Available in Kandinsky (native PDF reader, pdf-marks highlights, and legacy PDF++ links).",
  },
  "text-finder": {
    kind: "related",
    reason: "builtin",
    settingsPage: "files",
    summary: "Available in Kandinsky (Ctrl+F find, Ctrl+H replace, and Ctrl+Shift+F vault search).",
  },
  "obsidian-tasks-plugin": {
    kind: "related",
    reason: "builtin",
    summary: "Markdown checkboxes, dates, priority and recurring tasks. Review Tasks query blocks, custom statuses and global filters.",
  },
  "quickadd": {
    kind: "plugin",
    targetId: "quickadd",
    recommended: true,
    summary: "Choose saved Capture and Template actions from the command palette, including nested groups. Scripts, macros, custom destinations and line targeting need review.",
  },
  "recent-files-obsidian": {
    kind: "related",
    reason: "builtin",
    settingsPage: "files",
    summary: "Available in Kandinsky (Ctrl+O / Ctrl+P Quick Open recent files).",
  },
  "darlal-switcher-plus": {
    kind: "related",
    reason: "builtin",
    settingsPage: "keyboard",
    summary: "Available in Kandinsky (Ctrl+P / Ctrl+O searches notes, headings, symbols, tabs, and commands).",
  },
  "surfing": {
    kind: "related",
    reason: "builtin",
    settingsPage: "web",
    summary: "Available in Kandinsky (built-in web tabs and ad-blocked browsing windows).",
  },
  "obsidian-excalidraw-plugin": {
    kind: "related",
    reason: "builtin",
    settingsPage: "drawing",
    summary: "Available in Kandinsky (Settings → Drawing).",
  },


  "obsidian-linter": {
    kind: "related",
    reason: "review",
    summary: "Review your lint rules. The editor has formatting and frontmatter tools but does not import linter settings.",
  },
  "obsidian-kanban": {
    kind: "related",
    reason: "review",
    summary: "Bases supports Kanban views. Existing Kanban board syntax needs conversion.",
  },
  "obsidian-icon-folder": {
    kind: "related",
    reason: "review",
    summary: "Folder colors and custom note icons are built directly into the Pages sidebar.",
  },
  "auto-card-link": {
    kind: "related",
    reason: "review",
    summary: "Link previews and rich bookmarks are built into Kandinsky notes without cardlink blocks.",
  },
};
