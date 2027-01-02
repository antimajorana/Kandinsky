# Kandinsky

[Windows download and setup](guides/WINDOWS.md) · [Changelog](CHANGELOG.md) · [Report a bug](https://github.com/antimajorana/Kandinsky/issues/new?template=bug.yml) · [Give feedback](https://github.com/antimajorana/Kandinsky/issues/new?template=feedback.yml)

## Available in 2.0

- Search Settings, return from a narrow detail view and navigate menus with the keyboard. Home shows recent files in the right folder even when their details arrive out of order.
- Import notes with a clearer record of changes, duplicates and warnings. Resolve conflicting paths before importing.
- Reopen tabs and search an unchanged folder with less repeated work. Saves recheck the file after waiting for access.
- See the [release checklist](guides/QUALITY.md) for what the automated checks measure and what needs hands-on testing.

## Available in 1.5

- Use the keyboard to move through the rail and Settings, reorder pins and resize columns in a Base.
- Return to a short list of recent work on Home. Expand it to see more, including folder names for similar entries.
- Keep writing during image uploads and math loading. Repair an invalid settings file and retry from Settings.

## Available in 1.4

- Keep independent recovery copies for windows editing the same file. Each vault remembers its own reading positions.
- Reach Search and Outline in the dock with either tab layout. Switch between flush Paper panes and rounded Cards.
- Start a verified Windows installer from Settings. Downloads stay optional and each install needs confirmation.

## Available in 1.3

- Keep verified ZIP backups outside the vault and protect drafts during continuous typing or slow saves.
- Pause UI plugins in a single window for troubleshooting.
- Find the first search result while the index builds, and resume work from a simpler Home.
- Save a personal layout with Ctrl+Alt+W, rename it and undo an update or deletion. Previous personal layouts still open.
- Review changed settings, keep selections in unchanged notes and drag table records into notes as links.

## Available in 1.2

- Compare versions and restore selected edits in Recovery.
- Preview a suggested note and find misspelled file names.
- Name a custom theme in Appearance and share it as JSON.
- Check and optionally download future Windows releases from About & feedback.

- Get back to a note or PDF from Home. File loose notes and review captured links in Inbox.
- Start a personal note from a template, set a writing goal or schedule a local reminder.
- Choose a colour preset and workspace theme. The icon rail stays the same across themes. Preview a file or table row before opening it.
- Review an Obsidian or Notion import before copying it into your vault.
- Track background file indexing, check plugin health and review a bug report before sharing.

## Ongoing checks

1. Confirm keyboard, high-contrast and screen reader behavior on different Windows installations.
2. Compare startup, editing, long browsing sessions and large folders across devices. Automated checks cover 10,000 generated notes on disk and a simulated list of 50,000 files. Disk and network speeds vary.
3. Check real export samples with linked notes and attachments. Use a copy and keep the original until the contents have been checked.
4. Verify publisher signing on a Windows machine with an enrolled publishing identity. Confirm that private reporting is available before inviting sensitive reports.

## Known limitations

- The Windows installer shares a profile with prior beta versions. Windows may warn about an unsigned installer. See the [release notes](https://github.com/antimajorana/Kandinsky/releases) for signature status.
- Personal reminders and writing goals stay in the local profile. Windows can schedule anonymous reminders when the app is closed if you opt in. Other platforms require an open workspace. Editing a file name outside Kandinsky can leave preferences at its old path.
- Some sites require an external browser. Install only trusted plugins. Health checks report known loading and helper problems and cannot certify a plugin's behavior.
- Imports depend on the files included in an export. See [compatibility](guides/COMPATIBILITY.md) for unsupported Notion features and Obsidian plugins.
- See [Security](SECURITY.md) before sharing any sensitive information. If a private reporting channel is unavailable, keep the details private.
