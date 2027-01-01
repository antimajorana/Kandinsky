# <img src="crates/kandinsky-app/icons/128x128.png" alt="" width="48" height="48"> Kandinsky

Kandinsky is a workspace for Markdown notes, tasks, PDFs, and tables. Your **vault** is the folder that holds those files.

**[Download Kandinsky 1.1 for Windows x64](https://github.com/antimajorana/Kandinsky/releases/download/v1.1.0/Kandinsky_1.1.0_x64-setup.exe)** · [Installation and upgrades](docs/guides/WINDOWS.md) · [First-run guide](docs/guides/FIRST-RUN.md) · [Give feedback](https://github.com/antimajorana/Kandinsky/issues/new?template=feedback.yml)

[Roadmap and known issues](docs/ROADMAP.md) · [Privacy](docs/PRIVACY.md) · [Security](docs/SECURITY.md)

The installer updates an existing installation. Check the release notes for Windows signature status. Keep a backup and start with a new folder or a copy of your notes. No account is needed to write, search and link local notes.

On a fresh install, choose **Try a sample note** on the Welcome page. Choose **New vault…** when you're ready to keep notes in your own folder.

Choose **Settings → Appearance → Workspace theme** for Kandinsky, Notion, Obsidian or Folio. Use **My themes** to save and share a custom layout, colours and spacing without reorganizing your notes.

Press **Ctrl+P** to preview a note by name, even if you misspell it. To recover part of a previous version, open **F1 → Recovery Center** and choose a file to compare.

## The missing socks casebook

One striped sock vanished in the wash. Create a note called **Missing Socks** and type `[[Striped Sock]]` to link to its case. Give each case a `type` of `Sock case` and a `status`.

A **Base** shows matching notes as a table, board, or calendar. Press **F1**, search for **Bases**, and create `sock-cases.base`. Filter by type, sort by status, and embed the table in **Missing Socks** with `![[sock-cases.base]]`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/readme/workspace-dark.webp">
  <img src="docs/img/readme/workspace-light.webp" alt="Missing Socks note with links and an embedded table of missing and found socks">
</picture>

When another sock goes missing, select **New** in the Base. The example **Sock report** template asks for its color and where it was last seen. The answers are saved in a Markdown note that appears in the table. [Notes and templates](docs/guides/NOTES-SYSTEM.md#notes-from-templates)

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
