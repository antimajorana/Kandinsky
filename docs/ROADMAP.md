# Kandinsky public beta

[Windows download and setup](guides/BETA.md) · [Changelog](CHANGELOG.md) · [Report a bug](https://github.com/antimajorana/Kandinsky/issues/new?template=bug.yml) · [Give feedback](https://github.com/antimajorana/Kandinsky/issues/new?template=feedback.yml)

## In this beta

- Get back to a note or PDF from Home. File loose notes and review captured links in Inbox.
- Start a personal note from a template, set a writing goal or schedule a local reminder.
- Choose a colour preset and compact navigation. Preview a file or table row before opening it.
- Review an Obsidian or Notion import before copying it into your vault.
- Track background file indexing, check plugin health and review a bug report before sharing.

## What needs testing before a stable release

1. Confirm keyboard, high-contrast and screen reader behavior on different Windows installations.
2. Compare startup, editing, long browsing sessions and large folders across devices. The automated large workspace uses simulated listings. It cannot predict every disk or network folder.
3. Check real export samples with linked notes and attachments. Use a copy and keep the original until the contents have been checked.
4. Verify publisher signing on a Windows machine with an enrolled publishing identity. Confirm that private reporting is available before inviting sensitive reports.

## Known limitations

- The Windows beta shares an installation and profile with the regular app. Windows may warn about an unsigned installer. See the [release notes](https://github.com/antimajorana/Kandinsky/releases) for signature status.
- Personal reminders require an open workspace to deliver alerts. They do not wake a closed application. They and writing goals stay in the local profile.
- Some sites require an external browser. Install only trusted plugins. Health checks report known loading and helper problems and cannot certify a plugin's behavior.
- Imports depend on the files included in an export. See [compatibility](guides/COMPATIBILITY.md) for unsupported Notion features and Obsidian plugins.
- See [Security](SECURITY.md) before sharing any sensitive information. If a private reporting channel is unavailable, keep the details private.
