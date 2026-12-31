# Kandinsky for Windows · Public beta 3

This guide covers a previous beta. For the current installation and upgrade instructions, see [Kandinsky for Windows](WINDOWS.md).

[Download for Windows x64](https://github.com/antimajorana/Kandinsky/releases/download/v0.11.0-beta.3/Kandinsky_0.11.0-beta.3_x64-setup.exe) · [Release notes](https://github.com/antimajorana/Kandinsky/releases/tag/v0.11.0-beta.3) · [SHA-256 checksum](https://github.com/antimajorana/Kandinsky/releases/download/v0.11.0-beta.3/SHA256SUMS.txt)

Anyone can try this beta. You can keep a folder of Markdown notes on your computer without signing up or connecting to a server. We especially welcome feedback about where you got stuck on your first day.

## Before installing

- **Save your work and close Kandinsky.** This installer updates the same app and uses your existing profile. Copy important folders, including hidden files, to a separate backup. A new folder or a copy of your notes is a good place to try the beta.
- **Check the download.** Check the signature status in the release notes. Windows may show a security warning if the installer is unsigned. Only run software you trust. To check for a damaged download, open PowerShell in your Downloads folder, run `Get-FileHash .\Kandinsky_0.11.0-beta.3_x64-setup.exe`, and compare the entire hash with the checksum above.
- **Run the installer.** Windows may need an internet connection to install Microsoft WebView2. You only need the setup program. The archives listed on GitHub are optional plugins.

## Try it in five minutes

1. On a fresh install, choose **Try a sample note**. Check off an item in *Weekend walk*, add a sentence, close the tab, and find the note again with **Ctrl+P**. If you've used Kandinsky before, press **Ctrl+Alt+V** to choose a new folder.
2. Choose **New note**. Make a short list and type `[[` to link an idea. Return to **Home** to reopen a recent note. **Files** shows where it lives.
3. Open **Journal** and create a notebook for a hobby or project. Add a thought. Use **Research entry** when you need extra fields for sources and evidence.
4. Open **Settings → About & feedback**. Check that the version is **0.11.0-beta.3**. **View releases** shows newer installers when available.

## Things to try

- In **Settings → Appearance**, try a colour preset or turn on **Compact navigation**. Use **Tab** to move between controls and the arrow keys to navigate menus.
- Choose **New note** and use **Start with** to add a personal template. Select **Writing progress** beside the word count for a goal and today's note activity. Goals are local to the note path. Renaming a note may leave its previous goal behind.
- From the default Home page, open **Inbox**. Filter captured links or move a loose note from the vault root or notes folder. **Continue** reopens recent files. Bookmark a query in workspace search and choose **Saved searches** to use it again. A custom Home can reach the same tools with F1.
- Hold **Ctrl** or **Command** over a file or Base row. With the keyboard, focus a file or table cell and press **Alt+P**. Use **Escape** to dismiss the preview.
- Open **Notifications → Reminders** or find **Reminders** through F1. Choose once, daily or weekly. Snoozing keeps the next regular date intact. Choose **Done** to advance a repeating reminder. Reminders use local time and appear in the app when this vault is open.
- Use **F1 → Import Notes** to select an Obsidian folder or a Notion Markdown and CSV export. Check the source, target and sample file names for folder imports. The Obsidian folder picker skips hidden settings. A server workspace receives an entire ZIP, so remove private data from archives first. Choose **Start import**, then check the report and links. See [Compatibility](COMPATIBILITY.md).
- Open **Settings → Extensions → Installed** to check plugin health. A stopped helper can be idle until its next use. **Settings → Files & Links** can put inactive web tabs to sleep.

[Roadmap and known issues](../ROADMAP.md) · [Privacy](../PRIVACY.md)

## What stays on this device

Kandinsky edits the files in the folder you choose. It adds a `.kandinsky/` folder for settings and local state and can create `Home.page`. Existing custom home pages stay in place. Recovery drafts for Journal's daily thoughts and Calendar use the local app profile. They are unencrypted, can disappear if the profile is cleared, and do not sync. Keep a separate backup.

Opening websites and downloading extensions uses the network. Some sites limit in-app browsing. Use **Open in the browser** in the web tab for those sites. Only install extensions you trust.

## Get help or return to the regular release

- **[Report a bug](https://github.com/antimajorana/Kandinsky/issues/new?template=bug.yml)** with steps, the expected result and the result you saw. **Copy version** copies build information only.
- **[Give feedback](https://github.com/antimajorana/Kandinsky/issues/new?template=feedback.yml)** about anything confusing, missing or difficult. GitHub requires an account to post. Reports are public. Leave out personal notes, account details and private file paths. Follow the [security policy](../SECURITY.md) for sensitive reports.
- **Return to the [regular release](https://github.com/antimajorana/Kandinsky/releases/latest)** by saving your work, backing up your folders and closing the app. If Windows refuses to install an older version, uninstall the beta through Installed apps, keep your data and install the regular version. Use a copy of your backup if an older version cannot read new settings. Reinstalling the app does not undo changes to your notes.

[First-run guide](FIRST-RUN.md) · [Compatibility](COMPATIBILITY.md) · [Keyboard shortcuts](KEYS.md)
