# Your first notes in Kandinsky

A **vault** is a folder on your computer. Each note is a Markdown file that you can open in another text editor. You can write, search and link notes offline without an account.

Read the [Windows guide](WINDOWS.md) before updating an existing installation. Keep a separate backup of important notes.

## Try Kandinsky

On a fresh desktop installation, Kandinsky opens **Welcome**, a small vault in the app’s data folder. Choose **Try a sample note** to open *Weekend walk*. Tick a box and write a line under *What I noticed*. Close the tab and press **Ctrl+P**, then type `Weekend walk` to find it again.

The sample button creates `Weekend walk.md` only when you choose it. Opening it again keeps your edits. The sample stays in Welcome when you switch to your own folder.

If you have used Kandinsky before, the app normally opens your last vault. Press **Ctrl+Alt+V** to open the vault switcher. Earlier Welcome pages keep their original layout and may lack the sample button.

## Choose where to keep your notes

- **New vault…** opens the folder picker. Make a folder such as *My notes* or choose an empty one.
- **Open a folder…** opens your existing notes, including an Obsidian vault. For a first trial, use a copy. Kandinsky works directly in the folder you choose. It adds a `.kandinsky/` folder for settings and local state and creates a default `Home.page` if missing. Edits change the files in that folder.
- **More options → Connect to a server…** on Welcome is for people who already have a [Kandinsky server](SERVER.md). Skip it for local notes.

If you use OneDrive or another sync service, make the folder available offline and let it finish syncing before you edit on another device. Keep a backup separate from that folder.

## Write something of your own

1. Choose **New note** (the page with a plus in the sidebar, or on Home on a phone). Give your note a short title, such as *Places to go*.
2. Write a few lines. Type `[[` and choose another note to link to it.
3. Add a task with `- [ ] Pick a date`. Tick the box when you finish it.

The **+** beside the tabs lets you choose a template, drawing or canvas as well as a blank note. If your vault has no custom templates, **New note from a template…** offers **Default note** alongside starters such as **Travel plan**. In a Base, **Add row** creates a note using the current view’s filters.

On Home, you can tick tasks directly in **Focus**. The list below shows the rest. Choose **All** to see tasks from every note together.

To keep a useful arrangement, open a few notes and arrange the tabs, splits and sidebar. Press **Ctrl+Alt+W** and type a name such as *Weekend plans*. Press **Enter** to save. The first time, you can also accept the suggested name. Open **Workspaces** again to switch, update or rename your layouts. Your notes stay in the same folder.

If an interface update finds unsaved work, Kandinsky pauses the reload. Save your changes and choose **Retry reload** in the notice, or press **F1** and run **Reload the interface**.

| To do this | On Windows |
| --- | --- |
| Find a note by name | **Ctrl+P** |
| Find a command or feature | **F1** |
| Save or reopen a workspace | **Ctrl+Alt+W** |
| Switch vaults or open another folder | **Ctrl+Alt+V** |

See [more shortcuts](KEYS.md), [notes and templates](NOTES-SYSTEM.md) or [compatibility with other apps](COMPATIBILITY.md).

## If something goes wrong

If you cannot find a note, check the selected vault first. A note you wrote in Welcome stays there. If you see **Try again** while loading vaults, use it to reload the list. If the problem persists, [report a bug](https://github.com/antimajorana/Kandinsky/issues/new?template=bug.yml). Include your app version, operating system and steps to repeat the issue. Leave out personal paths, note contents and private links.

<details>
<summary>For developers and self-hosted installations</summary>

### What the desktop starts

`vault_to_open` in `crates/kandinsky-app/src/main.rs` opens a requested folder, the last vault or the app’s Welcome folder. It only creates `Home.page` when missing. The desktop template uses the `vaults` block with `sample: true`. The basic `{view: vaults}` block works in a page without offering a sample. Both call the same folder picker as the vault switcher. A core that cannot manage vaults redirects people to the desktop app.

The desktop scales a window larger than the monitor’s work area down to 95% of the available space. Vim keys are off by default.

### Command line

`kandinsky serve <folder>` initializes the chosen folder as a vault. With no folder argument the CLI looks for a vault around the current directory and otherwise serves the current directory. It refuses to initialize a bare home directory. See the [server guide](SERVER.md).

### Platform notes

The Windows app uses WebView2. Linux desktop packages use WebKitGTK 4.1 and GTK 3. The standalone server needs neither. Basic text search runs in the core. The Git panel can show local status without a Git executable, while commits, pull and push require Git. OCR uses Tesseract and compiling TeX requires a TeX distribution. SSH and container integrations depend on their respective external tools.

### Regression checks

`ui/tests/first-run.spec.ts` starts a core in an isolated home and checks the new vault, Settings, folder picker fallback and bare-home refusal. `ui/tests/welcome-vault.spec.ts` exercises the desktop Welcome template in a disposable vault, including picker cancellation and preservation of sample edits. The Rust test `the_welcome_page_parses_and_leads_to_a_vault` verifies that the page parses and offers a vault chooser.

</details>
