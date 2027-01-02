# Privacy in Kandinsky

Kandinsky can open a folder of notes on your computer without an account. When you use a local folder, creating, editing and searching notes works locally. The app can write a Home page, settings, indexes, version history and recovery data in the folder. Other people with access to the folder or device may be able to read them.

**Vault Trash** keeps deleted items, including hidden files inside folders, in `.kandinsky/trash` until restored or removed. A copy or sync of the whole folder can include these files. The app’s optional ZIP backups skip Kandinsky’s internal folders.

Desktop vault backups are optional. The ZIP files are **unencrypted** and include hidden files and files you exclude from search. Anyone with access to the destination can read them. A cloud or shared folder may send them to other devices. Kandinsky keeps the destination path, schedule and verification records in your local app settings. Turning off daily copies leaves existing archives in place.

## What stays in the app profile

Appearance choices, personal reminders, writing goals and some drafts and recent positions use the current device or browser profile. These are unencrypted. Clearing site data or changing profiles can erase them. A copy of the notes folder alone may omit them. Remove a reminder in **Notifications → Reminders** and change a writing goal in the note's writing panel.

## What can leave your device

- On Windows, **Check for updates** reads the latest public release from GitHub without sending note content or an account token. Weekly checks and automatic downloads are separate opt-ins. Downloads contact GitHub and its release asset hosts. The installer stays in the local app cache and the profile remembers its tag and SHA-256. Choosing **Install update** requests fresh release details and checksums from GitHub before asking you to start Windows setup. Installation is always manual.
- A custom theme stays on this device. Exported JSON contains the theme name and appearance settings. Review the name before sharing.
- **Windows alerts when Kandinsky is closed** is off by default. Opting in registers up to 64 upcoming times with Windows and uses generic notification text. The schedule can outlive the app. Turn the option off before removing a profile or deleting a vault to cancel pending alerts.

- Opening a server workspace sends requests, notes, imports and edits to that server. Use a server you trust. A shared or synced folder also follows the rules of the sharing service.
- Picking an Obsidian folder excludes dot-prefixed files and folders, including plugin settings, before transfer. A ZIP goes to the workspace whole. Check archives for sensitive data before importing them, especially on a server.
- Web tabs and external links contact the selected sites. Sites may use cookies. Manage the in-app browser in **Settings → Files & Links**.
- The extension catalog and installer can contact GitHub. Extensions, accounts, remote attachments and online integrations can contact their providers. Review permissions before installing or enabling an extension. Third-party software has its own policies.
- A draft under **Settings → About & feedback** stays in memory until you follow its GitHub link. Diagnostics are optional. The preview shows the build, app type, plugin counts and connection state when available. It excludes note text, vault paths, plugin names and logs. Your own description can include anything you type. Opening the link sends the draft in the URL to GitHub and may save that URL in history. GitHub issues are public once posted.

Use [security reporting instructions](SECURITY.md) for sensitive issues. Never put secrets, private notes or identifying screenshots in public reports.
