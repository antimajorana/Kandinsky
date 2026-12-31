# Research in Kandinsky

Open **Journal** in the sidebar or search for it with F1. Pick a notebook and a day to write a thought, or choose **Research entry** for a structured form and searchable archive. Use **More tools** for imports, vault health and portable workspaces.

## Set up the workspace

Use the sliders beside **More tools** to choose and order shortcuts. Move a tool to the top with the arrows. Uncheck it to keep it in **More tools**, where you can type to find it. **Restore default shortcuts** resets these choices. Click **Files**, **Open** when using Sidebar tabs, or **Favorites** to fold the section. Kandinsky remembers which sections you folded. The grid beside the vault name opens saved layouts.

**Search** or **F1** opens one palette. Choose **Files**, **Commands**, **Tabs** or **Capture**. **More** shows **Headings**, **Links** and **Backlinks**. **Search in workspace** carries the text into the full search view. In a note, Ctrl+K inserts a link.

In **Settings → Appearance → Tab position**, choose **Top** for tabs above each document group or **Sidebar** for the Open list. Top is the default. In Top mode, use **Recent tabs** in the header to switch open tabs or reopen one of the last 20 local files closed in this window. Ctrl+Shift+A opens the menu when the header is available. The header's **New…** button opens the new item picker. Ctrl+1 through Ctrl+8 select tabs in the active group's order and Ctrl+9 selects its last tab. Sidebar mode uses the sidebar order, with pins first.

On Home, pick a recent file to continue reading. **Getting started** expands the shortcut guide. Enter a thought in the capture box and use **Save** or Enter to put it in the daily log.

In a note, select **Contents** to jump to a heading. Choose **Open outline** to keep the list in view. The folder above the text opens its location. Its arrow lists parent folders and navigation history. **Page actions → Reading layout** groups text size, page width, typewriter mode, backlinks and writing direction. Use **Focus** or F11 to hide the surrounding panels, then F11 to return.

In **Library → References**, search by title, author or key. Use **Add paper** to look up a paper or drop a PDF into References. **Library actions** opens the inbox, folder scan, duplicate checks and Zotero tools. Select a paper and open **More** to copy citations or edit metadata. In a PDF, **More PDF actions** holds extra tools. On a narrow screen, open **Annotate** to choose a mark.

Right-click a desktop tab and choose **Tab group** to organize related tabs within a pane. Use Ctrl+Shift+T to reopen the last closed file. Drag a favorite to reorder it, or use its menu to move it up or down. **File options** contains sorting, collapse and reveal.

Open **Page actions → Reading layout → Reading style** to preview fonts, spacing, width and palette together. **Apply** changes text settings across the workspace. A page's own full-width or small-text override still applies. In a linked note preview, choose **Pin to reading margin**. You can also put the caret on a link and press Alt+Shift+Enter or use **Linked notes** in Page actions. Escape returns to the note.

With **Search in workspace**, bookmark the current words to save them in Favorites. Clear the query to find saved searches and recent choices. A near match for a mistyped filename appears under **Similar filenames** when there are no direct hits. These suggestions never enter a replacement.

## Open a notebook

**Journal** opens the notebook shelf. The previous Daybook command opens the same place. **Home** opens your dashboard or custom home document. To embed the shelf on a page, add a `daybook` block.

Choose **New notebook** and give it a name. The cover, research question, source and first step are optional. **Edit notebook** lets you change the artwork or add a question later. Each notebook has a regular note in `research/notebooks/<project>.md`. An existing collection of journal entries without a notebook note keeps a stable cover based on its name.

Open **Recurring prompts** to write a template for a daily, weekday, weekly or monthly entry. Select a prompt on a matching day to add its text to your draft. You can edit it before saving. Skipping a day leaves the journal untouched.

Select a marked day to read its entries. The arrows beside the date skip to another day with entries. On a phone, the calendar button shows the month. **Today** returns to the current date. Type in **Add a thought** and press Enter to save to the selected date. Shift+Enter adds a line. The pencil opens the title and next steps fields. Checking a step updates its original note. Save drafts before leaving the view.

## Keep a journal

Choose **Journal → Research entry**. The project and date start from the selected notebook and day. The project field filters journal entries and manuscript drafts. Type a project name to start one when saving. An empty field saves under `General`. Choose **Notebooks** to return to the shelf.

On a narrow screen, switch between **New entry** and **Entries** without losing the text in the form. Save the entry before reloading or leaving the app. Write a title and notes. Under **Details**, set the date, entry type, research question, source and evidence status. A source may be a note path, a link or a citation. One line in **Next steps** becomes one Markdown checkbox. The evidence label records your assessment. Model review, numerical checks, human review and formal proof mean different things. Selecting a label performs no check.

The file is `research/journal/<project>/<local date and time> <title>.md`. Search by date, project or title. Open the entry for full editing. Use full-text search for its contents.

## Optional writing tools

Turn on **Manuscripts & citations** in **Settings → Extensions → Installed**. This adds **Manuscripts** to the sidebar. Choose **Citations** in a manuscript, from **More tools** or from the command palette. Switching the plugin off leaves the Markdown files in place. The Journal, Library, PDF reader and ordinary links have their own controls.

### Explore a paper

Enable **Catalog · Science** 0.8.0 or later for online lookups. Select a library paper or type an identifier, then click **Look up**. This is the only time these tools contact a provider. The optional contact email in Catalog · Science accompanies OpenAlex requests.

| Identifier | Provider | Result |
| --- | --- | --- |
| DOI or OpenAlex work ID | OpenAlex | The selected paper, up to 25 recent papers citing it, 15 references and 10 related papers |
| arXiv identifier | arXiv | Latest version and versions you previously looked up in this vault |

**Explore citations** looks up a connected paper. Suggested reading ranks related and citing papers and references using relationship type and terms shared with your library. It skips papers already saved and known retractions. Related papers may have no direct citation. The network stays in the current tab. An arXiv lookup saves the returned metadata in `.kandinsky/research/versions.json`. Gaps between lookups can leave intermediate versions out of this history.

### Assemble a manuscript

Create a manuscript, choose Markdown files, and optionally restrict each section to a heading or `^block`. The ordered embeds live between section markers in `research/manuscripts/<project>/<title>.md`. Open a section to write. Reorder or unlink it from the outline. Unlinking preserves the source. Keep other draft text outside the two markers.

**Check draft** reads the saved sources and compiles the chosen sections. Review the report for stale dependencies, missing links and anchors, placeholders, private annotations, nested embeds and unresolved `@citekey` citations. The check consults library keys and visible BibTeX files. Use `[[citekey]]` for a paper note. Checks are heuristic and can flag issues elsewhere in a section's source note. Review the compiled text before sharing. Dynamic content, figures and bibliography files need a separate check. Download the checked Markdown or keep a copy in `research/revisions/`. The snapshot contains the checked text, so run the check again after changes.

## Check the vault

**More tools → Vault health → Scan vault** reads indexed files. It reports conflicts, duplicates, unresolved links, missing anchors, schema and Base rule issues, missing Canvas references, PDF mark associations, isolated notes and selected Obsidian syntax. Open a finding at the reported line. **All links and backlinks** filters by source or destination. **Retarget** previews a replacement for one link or matching links within that note. Labels and embed syntax stay in place. File changes after a preview require a fresh review.

The scan skips remote URLs and code examples inside Markdown fences. It does not execute plugin scripts, certify every PDF is accessible offline, or replace a backup. The JSON report includes file paths and link targets.

## Move a workspace

**More tools → Portable workspaces → Export current layout** saves a JSON layout with relative file paths, pane splits, dashboard pages, sidebar width, visibility and folded sections. Move the underlying files separately. The import preview allows one folder prefix to be changed. Resolve missing files and choose a new workspace name before importing. A portable layout excludes terminal sessions and commands, web and plugin panes, hidden files and floating windows.

To bring your preferences along, check **Include my sidebar, keyboard shortcuts and extension choices** before exporting. This includes the current vault’s sidebar order, supported custom key bindings and extension switches. Extension files, account details and settings stay in the source vault.

On import, review the differences and select the changes you want. **Apply selected preferences** changes the current vault immediately. Existing keyboard conflicts and missing extensions are flagged. An extension that needs permission still asks for it. **Import workspace** saves the layout separately. Opening the saved layout leaves the vault’s shortcuts and extensions alone.

## Work with project files

The **Files** toolbar can create a folder relative to the selected row, sort by name or last modified, collapse folders and reveal the current file. Folders stay ahead of files. Use the arrow keys to navigate the tree and Shift+F10 for a row's menu, where you can create a note or folder.

Use the folder button beside **Files** to open the explorer. **Places** lists locations and Ctrl+F filters files. Choose **Folder actions → View as Base** or right-click a folder and choose **View as Base**. Switch between **Files** and **Base** to see locations or properties. Search by filename or relative path. **Include subfolders** widens the collection. **Save as Base** saves these choices in a live `.base` file. New matching files appear automatically.

To collect material from several folders, open **Daybook → Project files → Add file**. Choose an existing file to add this notebook to its `projects` property. A file can belong to several projects. The notebook and its journal entries are included automatically.

Select a row to preview its contents, change its status, link a source, or follow its backlinks. **Back to files** closes the preview. From a saved Base, choose **View options → Inspect files**. **Return to full view** returns to the table, board or other view. The inspector uses the rows in the selected view.

Browsing leaves your files alone. Markdown notes store their own properties. Other files use their linked companion note. If a data file has no companion, its first edit creates one beside it, such as `signal.csv.md` for `signal.csv`. An existing note with that name is protected. **Undo** reverses the latest property edit and keeps the companion. Bulk editing and validation in **Data tools** apply to Markdown rows.

Choose **Move…** in the inspector and enter a folder path, or `/` for the vault root. Review the proposed changes to indexed Markdown links before choosing **Move file**. An existing file at the destination stops the move. A linked metadata note can stay in its original folder. **Undo** moves the file back and updates links again.

**Compare** starts with the selected file and a second file, preferring a matching filename. Change the selection to compare up to four records, their properties, linked figures and measurements. For a plot, choose numeric columns with matching headers. Check that the runs use the same units.

## Edit a database

Open a `.base` file and choose **View options → Data tools**. Build a form with ordered fields, labels, types, choices and required values. **New** uses this form alongside template questions. **Validation** checks Markdown notes in the current view. An external editor can still write arbitrary Markdown.

In **Bulk edit**, select individual rows or all visible rows. Set one property or paste a rectangle with tab-separated columns in view order. Enter property keys in the same order as the columns. Empty cells clear values. Define typed fields before pasting numbers or lists. Check each old and new value, then apply. Saves run per note. The latest batch can be undone while this Base remains open. Notes changed since the edit are skipped. History and related-note updates follow ordinary file saves. Automation side effects and changes to other notes require separate review.

In **Automations**, choose a trigger, arrange actions with the arrows and open the sample preview. It expands `{{title}}`, `{{path}}` and `{{date}}` locally. It does not execute a rule, verify permissions or test every related-note lookup.
