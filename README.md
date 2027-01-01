# <img src="crates/kandinsky-app/icons/128x128.png" alt="" width="48" height="48"> Kandinsky

Kandinsky is a workspace for Markdown notes, tasks, PDFs, and tables. Your **vault** is the folder that holds those files.

**[Download Kandinsky for Windows x64](https://github.com/antimajorana/Kandinsky/releases/latest)** · [Installation and upgrades](docs/guides/WINDOWS.md) · [First-run guide](docs/guides/FIRST-RUN.md) · [Give feedback](https://github.com/antimajorana/Kandinsky/issues/new?template=feedback.yml)

[Roadmap and known issues](docs/ROADMAP.md) · [Privacy](docs/PRIVACY.md) · [Security](docs/SECURITY.md)

The installer updates an existing installation. Check the release notes for Windows signature status. Keep a backup and start with a new folder or a copy of your notes. No account is needed to write, search and link local notes.

On a fresh install, choose **Try a sample note** on the Welcome page. Choose **New vault…** when you’re ready to keep notes in your own folder. The default **Home** shows quick capture, recent work, focus and tasks. Open **More on Home** for daily notes, deadlines and activity.

Desktop shortcuts use an icon rail across all four workspace layouts. Choose a colour preset in **Settings → Appearance**, or open **Display, reading and navigation** to change the workspace layout. Use **My themes** to preview or share a preset and choose whether to apply it on this device or save its colours in this vault. [Settings guide](docs/guides/SETTINGS.md)

Press **Ctrl+P** to preview a note by name, even if you misspell it. The file tree keeps long folders responsive by rendering the rows near your view. Open **F1 → Recovery Center** to save a copy of an unsaved draft or select changes to restore from an earlier file version.

## The missing socks casebook

One striped sock vanished in the wash. Create a note called **Missing Socks** and type `[[Striped Sock]]` to link to its case. Give each case a `type` of `Sock case` and a `status`.

A **Base** shows matching notes as a table, board, or calendar. Press **F1**, search for **Bases**, and create `sock-cases.base`. Use **Filter → All views** to show only sock cases, then **View options → Sort and group…** to sort by status. Embed the table in **Missing Socks** with `![[sock-cases.base]]`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/readme/workspace-dark.webp">
  <img src="docs/img/readme/workspace-light.webp" alt="Missing Socks note with links and an embedded table of missing and found socks">
</picture>

When another sock goes missing, select **New note** in the Base. The example **Sock report** template asks for its colour and where it was last seen. The answers are saved in a Markdown note that appears in the table. [Notes and templates](docs/guides/NOTES-SYSTEM.md#notes-from-templates)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/readme/base-template-dark.webp">
  <img src="docs/img/readme/base-template-light.webp" alt="Sock report template with prompts for color and last known location">
</picture>

## Build from source

For local development, use Rust stable and Node 24.

```sh
npm --prefix ui ci
bash scripts/dev/dev.sh /path/to/vault
```

[Documentation](docs/INDEX.md) · [Compatibility](docs/guides/COMPATIBILITY.md) · [Self-hosting](docs/guides/SERVER.md) · [Changelog](docs/CHANGELOG.md)

[AGPL-3.0-or-later](LICENSE) · [License notices](docs/THIRD-PARTY.md)

Kandinsky is based on the core of [Alneb/Atlas](https://github.com/Alneb/atlas).
