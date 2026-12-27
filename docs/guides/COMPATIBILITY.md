# Obsidian and Notion compatibility

Kandinsky is a file-based workspace. This table describes how common workflows translate and where the formats or services differ.

| Workflow | What Kandinsky supports | Limits |
| --- | --- | --- |
| Obsidian vaults | Open the same folder and edit Markdown, including wikilinks, callouts, properties, and task fields. Search and backlinks use the vault’s files. | Rendering and extension behavior can differ. [Markdown rendering](MD-RENDERING.md) · [Tasks](TASKS.md) |
| Obsidian extensions | Inspect Obsidian plugins and install Kandinsky equivalents for selected plugins. | Community plugins generally need a Kandinsky equivalent or a port to its plugin API. [Plugins](PLUGINS.md) |
| Notion pages and databases | Import Markdown and CSV exports. Imports rewrite internal links and turn exported database rows into notes and Bases. Compose pages from blocks and view notes in tables, lists, boards, cards, calendars, or timelines. | Exports carry a snapshot of the data. Rebuild formulas, relations, and automations where they depend on Notion’s own database model. [Import test](../../crates/kandinsky-core/src/importers/notion.rs) · [Bases](#bases-and-automations) |
| Collaboration | Edit a note live from connected windows, leave comments, and self-host a vault with sign-in. | The server controls access to vaults. Notion-style sharing permissions for individual pages and managed team workspaces are outside that model. [Live editing test](../../ui/tests/note-live.spec.ts) · [Server](SERVER.md) |
| Offline sync | Work on a local copy and use a vault mirror to coordinate writes. Compatible offline edits can merge. | Overlapping offline changes can leave a conflict copy for review. [Merge implementation](../../crates/kandinsky-core/src/sync_merge.rs) |
| Files and attachments | Open common file types alongside notes. Existing Excel workbooks open read-only. CSV and TSV are editable, and you can export a new workbook. | Companion notes and editing features depend on the file type. [Table tests](../../ui/tests/table-sheet.spec.ts) |
| Devices and integrations | Use the desktop, Android, or a browser connected to your server. Plugins declare which platforms they support. | Platform and plugin maturity varies. Some integrations need their own accounts or services. [Android](ANDROID.md) · [Plugin maturity](PLUGIN-MATURITY.md) |

## Moving between apps

Choose **Obsidian vault** for a folder or archive containing ordinary Markdown and assets. Auto-detection recognizes `.obsidian` paths, Bases, Canvas and Excalidraw files. The copy keeps the folder tree including nested archives. It skips hidden paths, including Obsidian's executable plugins. Check the downloadable report for skipped files and conflicts. The original folder can also be opened directly.

Notion imports resolve exported links by source path or page ID. Identical notes and Bases at their original destinations are skipped on subsequent imports. A conflicting local file is preserved and reported. Moving a page, renaming it or changing the destination can produce a new file. Exported date ranges remain text, as do zero-prefixed identifiers and ordinary comma-containing text. Formula values in a CSV are snapshots. Review the result with [Vault health](RESEARCH.md#check-the-vault).

## Obsidian adapters

Open a folder containing the original `.obsidian/plugins` directory to use its settings. **Import notes** copies Markdown and assets and skips that hidden directory. Kandinsky never needs an Obsidian plugin's executable to launch an adapter.

**More tools → Extensions → Your Obsidian Plugins** shows each detected plugin, the version and whether it is enabled in Obsidian. A switch controls the Kandinsky adapter. **Active** means it loaded. **Available** means it can be installed here. **No known adapter** means the workflow needs a port or another approach. Some plugins have related built-in tools with different file formats. Check **More tools → Vault health → Scan vault** for notes with plugin-specific syntax.

| Workflow | Supported subset | Check before migrating |
| --- | --- | --- |
| QuickAdd | Nested Multi choices, text or task captures, simple template notes, fixed folders and local dates | Macros, scripts, clipboard actions, property updates and cursor or heading placement need a separate workflow. |
| Templater | Folder rules, core placeholders, literal arguments for common `tp.file` and `tp.date` functions, simple frontmatter fields | JavaScript requires a trusted vault and the explicit **Run JavaScript in templates** setting. |
| Dataview | Common TABLE, LIST and TASK queries | Check custom functions and result counts. **Enable DataviewJS** runs JavaScript from notes and starts off. |
| Tasks | Checkbox lines, dates, priority and recurring tasks | Check query syntax, custom statuses and global filters against [Tasks](TASKS.md). |
| Other packaged adapters | External files, folder notes, footnotes, pasted image naming, pseudocode and tags | Inspect each adapter's scope and settings. Original plugin binaries do not run through these adapters. |

### QuickAdd

Enable **QuickAdd** under **Your Obsidian Plugins** or **Browse Plugins**. Choose **Use QuickAdd** or press F1 and look for **QuickAdd**. The chooser reads `.obsidian/plugins/quickadd/data.json` each time. Individual choices marked as commands are also registered when the adapter loads. Reload after adding direct commands. **Needs review** marks known unsupported options. Unsupported fields encountered during expansion also stop the operation.

- Use `{{VALUE}}` or `{{NAME}}` for one prompted value, `{{DATE:YYYY-MM-DD}}` for a local date and `{{TIME:HH-mm}}` for a time in a file name.
- Captures can insert after frontmatter or at the bottom of a Markdown note. Active-note captures require top or bottom placement. A missing note needs creation enabled in the choice.
- Each write previews the destination and an excerpt. Cancelling leaves the file alone. Existing notes are checked again before insertion. New files use create-only writes.

For design references and links to the compatible schemas, see the [GitHub comparison](WORKSPACE-ALTERNATIVES.md).

## Bases and automations

Use **Data tools** for Base-wide form rules, view validation, selected-row edits and rectangular paste. [Database editing](RESEARCH.md#edit-a-database) explains the preview and undo limits.

To create a row, select **New**, enter a title, and choose a Markdown template or a blank note. Template questions appear in the same form. Each view can save a default template, and its filters supply the row’s initial property values. Bulk editing, per-Base property validation, and a visual editor for template rules remain open.

Bases has filters, sorting, groups, formulas, linked-note relations, and rollups. Rules run when a note is created, when a property changes, or when you select **Run on row** in **Automations**. You can set properties on the triggering row, append to the daily note, create a row in another Base with an optional link back, or update rows linked through a relation. Rules run their actions in order. The 50 most recent runs for each Base show which files changed and where a run stopped. Recurring templates can create notes on a daily, weekly, or monthly cadence. [Automation implementation](DEVELOPING.md#bases-automations)

Automatic rules fire on writes through Kandinsky. External file writes and dedicated webhook triggers remain unsupported. Authenticated integrations can run manual rules through the API. Notion formula expressions and automation definitions need to be translated when migrating.
