# Settings

Open Settings from the gear on the icon rail or press **Ctrl+,** on Windows. Search across pages by setting name, description or related words. Results include settings inside collapsed sections and commands from **Quick actions**. Press **Down** or **Enter** in the search box to focus the first match. Press **Esc** to clear the search, or choose **Clear settings search** to return focus to the box.

Select **Show changed settings** beside the search box or type `modified` to see which options differ from their defaults. Add a word to narrow the results, for example `modified accent`. Use the reset control beside an option to restore its default. **Undo** restores the previous value if it is still safe to do so.

## Appearance

Choose **System**, **Light**, **Dark**, **Warm paper** or **Monochrome** in **Settings → Appearance**. A preset sets the mode, palettes and accent. System and Monochrome follow your system’s light or dark mode. Use **Use one look across vaults** to keep appearance choices on this device. With the switch off, the colour presets apply to the current vault.

Below **Colour presets**, choose Kandinsky, Notion, Obsidian or Folio under **Workspace layout**. Layouts change page and tab styling on this device without changing your colours. The desktop shortcuts use the same icon rail in every layout.

Open **Display, reading and navigation** to choose individual day and night palettes, an accent colour, pane shapes and tab position. **Compact navigation** fits more files and tabs on this screen. **Focus on one pane** temporarily hides the other split panes when you enter Focus.

Text size and contrast have controls on the main Appearance page. Use **Preview reading style…** to try a note font, line spacing and width before applying them. The full font settings and **Appearance preview** are in **Display, reading and navigation**. An active Obsidian community theme takes precedence over the built-in choices. To switch back, choose **Workspace palette** under **Obsidian community theme**.

### My themes

Open **My themes** when using the built-in palettes. Name and preview a theme, or choose **Import** to review a Kandinsky theme JSON file. **Export** shares its name and appearance options.

Choose where to apply the theme before selecting **Apply** or **Save and apply**.

- **All vaults on this device** applies the full preset, including layout, pane style and navigation density. The appearance preferences are stored on this device.
- **This vault’s colours** saves the mode, day and night palettes, and accent in the vault’s configuration. Turn off **Use one look across vaults** to make this choice available in desktop and web Settings.

Select **Undo** in the confirmation notice to restore the previous appearance. Kandinsky checks for subsequent changes before undoing the theme.

## Sidebar shortcuts

Open **Customize sidebar** beside **More tools**, or use **F1 → Customize sidebar and phone shortcuts**. You can also find the command under **Settings → Appearance → Quick actions**. Reorder shortcuts with the arrows. Turning off a shortcut moves it to **More tools**. The first two visible shortcuts appear on the mobile web bar. **Restore default shortcuts** resets these choices. Set keyboard bindings under **Shortcuts**. [Moving a workspace](RESEARCH.md#move-a-workspace)

## Settings pages

Press ↓ in the empty search box to focus the first page. Move through the list with ↑ and ↓, then press Enter to open a page. In a narrow window or split, use the back button to return to the same row.

| Page | What you can change |
|---|---|
| Appearance | Themes, text size, contrast, reading style, tab placement, and display and navigation options |
| Editor & Notes | Writing tools, link previews, properties, tasks, templates, attachments and Markdown behaviour |
| Calendar & Daily Notes | Week start, calendar feeds, daily note locations and templates, Windows alerts, and activity tracking |
| Files & Links | Excluded paths, link and browser behaviour, libraries, web data, and default file openers |
| PDF & Citations | PDF viewer, drawing and LaTeX options |
| Shortcuts | Keyboard shortcuts and the Quick Capture global hotkey |
| Extensions | Installed and optional tools, extension health, and additional workspace settings |
| About & feedback | Version and build, updates, feedback and bug reports |

**Quick actions** lists commands and their keyboard shortcuts. The expandable sections group less frequently used settings. Changed configuration fields offer a reset. Changes save as you make them.

In **Files & Links**, choose **Sleep inactive web tabs** to free memory on demand. A sleeping site reloads when you return to its tab.

Use **Extensions → Installed → Check health** to query helper state. Open an affected extension for its settings and compatibility details. **Your Obsidian Plugins** lists matching adapters when Kandinsky detects Obsidian plugins in this vault. [Obsidian compatibility](COMPATIBILITY.md#obsidian-adapters)

Enable **Manuscripts & citations** under **Extensions → Installed** to use the optional writing tools. The switch adds `"manuscripts"` to `[plugins] opt_in` in `.kandinsky/config.toml`. An entry in `off` takes precedence. [Writing tools](RESEARCH.md#optional-writing-tools)

With **Developer mode** on, Settings also shows Accounts, configurable extension pages, code-editor options, and the **Advanced & Server settings** disclosure under **Extensions**.

## Home and recovery

The default Home page puts quick capture, recent work, focus and tasks first. Open **More on Home** for daily log entries, deadlines and activity. To edit your dashboard, open **Settings → Calendar & Daily Notes → Go further → Edit Home layout**. The app creates a `Home.page` when needed. If the file contains the untouched earlier template, the app displays the new default while keeping the file on disk. A customized Home page uses its saved layout. [Custom pages](MALLEABLE.md)

Open **F1 → Recovery Center** to find unsaved drafts, file versions and earlier tab layouts. Under **Unsaved drafts**, choose **Review → Save a copy** to keep the draft as a new file under `Recovered/`. Under **File versions**, choose a file and compare a saved version with the current file. Use **Choose changes** to select the parts to bring back, review **Preview result**, and select **Restore selected**. The app checks for newer edits and keeps a backup before replacing text. Choose **Save a copy** to keep the version in a separate file.

Two windows editing the same note can keep separate drafts. Review each copy before restoring or discarding it. If the draft changes while you review it, open the latest copy and review it again.

Editor saves check the file contents as well as the timestamp before writing. Kandinsky attempts to save or keep a recovery draft when its window is hidden and reports a failure to keep the draft. Local file history checks the integrity of snapshots and can fall back to a second index if the first is unreadable. Keep regular vault backups, including hidden files.

## Windows alerts and updates

**Calendar & Daily Notes → Windows alerts when Kandinsky is closed** opts the current vault into Windows notifications. The option is also available in **Reminders**. Windows receives notification times and generic text. Quiet hours and disabled permissions can prevent delivery. A scheduling failure offers a retry.

Open **Settings → About & feedback** to see your version, view available releases, report a bug or give feedback. **Copy version** includes the version and available build identifiers. **Prepare a bug report** lets you preview an optional diagnostic summary before opening a public GitHub issue form.

On Windows, **Check for updates** reads the latest stable release from GitHub. **Check weekly** is optional and applies to this device. Turn on **Download automatically** to save future installers in the background. **Show in folder** checks the saved file again and selects it in Explorer. To start setup directly, choose **Install update**, then **Quit and install**. Installation always requires confirmation. [Installation and upgrades](WINDOWS.md)

## Vault configuration and settings blocks

If Settings cannot load, check your connection and choose **Try again**. If the file contains an error, choose **Open settings file**, correct the problem, save it and return to Settings. Kandinsky checks edits before replacing the vault configuration. The last known appearance may still be visible while the file is unavailable.

If a damaged file prevents the vault from opening, use a text editor to make a copy of the file shown on the recovery screen. Fix the original or restore a working copy, then choose **Try again**. The vault stays closed during repair so disabled plugins stay off.

Vault settings are stored in `.kandinsky/config.toml`. Settings reads field labels, descriptions, defaults and supported clients from the configuration schema. Per-device appearance choices, desktop layout and navigation density use this device’s preferences.

Common Appearance keys in the vault include `[ui] theme`, `palette`, `palette_dark`, `accent`, `shape` and `contrast`. Leave `palette_dark` unset to use the day palette at night. Clear `accent` to use the palette’s own accent. The paper shape uses flush panes and the cards shape rounds them. High contrast applies over the selected palette. The editor’s prose font, width and line height are in `[editor]`.

You can place a Settings page inside a custom page with `{ view: settings, page: appearance }`. The same view works with `type: settings` and `page: appearance` in a fenced `view` block in a note. These controls edit the same settings as the Settings pane. [Custom pages](MALLEABLE.md)

### For contributors

- `ui/src/lib/settings-schema.ts` reads the schema served by `GET /api/config`. Labels, choice names and host restrictions are supplied by `crates/kandinsky-core/src/settings_layout.rs`.
- `ui/src/lib/settings-pages.ts` places dotted config fields into primary or expandable sections. Unclaimed fields go in Extensions. `HIDDEN` excludes fields managed in custom panels.
- `ui/src/panes/Settings.svelte` searches fields, command names and custom controls. `SettingsPage.svelte` renders pages in the pane and in embedded settings blocks.
- `SettingField.svelte` renders switches, segmented choices, selects, sliders, inputs and palette swatches. Detected font and file choices load on demand.
- `ui/tests/settings.spec.ts`, `appearance-access.spec.ts` and `custom-themes.spec.ts` cover Settings navigation, search, appearance and theme import, apply and Undo. [Development guide](DEVELOPING.md)
