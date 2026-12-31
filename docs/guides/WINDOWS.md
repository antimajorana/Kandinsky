# Kandinsky 1.0 for Windows

[Windows x64 installer](https://github.com/antimajorana/Kandinsky/releases/download/v1.0.0/Kandinsky_1.0.0_x64-setup.exe) · [SHA-256 checksum](https://github.com/antimajorana/Kandinsky/releases/download/v1.0.0/SHA256SUMS.txt) · [Release notes](https://github.com/antimajorana/Kandinsky/releases/tag/v1.0.0)

## Installing or upgrading

1. **Save your work, back up your vault and close Kandinsky.** Include hidden files in the backup. The regular and beta builds share the installation and local profile. Keep the existing profile if you want to keep local preferences and reminders.
2. Download the setup program from the official release. The other archives are optional plugins. Read the signature status in the release notes. Windows may warn about an unsigned installer.
3. To check the file, open PowerShell in your Downloads folder and run `Get-FileHash .\Kandinsky_1.0.0_x64-setup.exe`. Compare the complete result with the checksum above. You can also use GitHub CLI to check the build provenance with `gh attestation verify .\Kandinsky_1.0.0_x64-setup.exe --repo antimajorana/Kandinsky`. Run only software you trust.
4. Run the installer. Windows may need Internet access to install the WebView2 runtime. After upgrading, open **Settings → About & feedback** and confirm the version. Check your notes and attachments before removing older copies.
5. For future releases, use **Check for updates**. **Check weekly** is optional. It checks GitHub when you run Kandinsky and lets you choose when to download. Keep it off for fully offline use.

## Getting comfortable

- On your first visit, choose **Try a sample note** or open a folder. With **Ctrl+P**, find a note by name. Press **F1** to find a command.
- **Settings → Appearance** changes the desktop layout without moving files. Kandinsky places shortcuts in pairs. Notion stacks them under Search. Obsidian keeps a rail of tools beside Files. Folio gives prose a narrower page. Choose light or dark separately.
- **Inbox** gathers loose notes and captures. **Notifications** shows alerts and reminders. For a reminder while the app is closed, turn on **Windows alerts when Kandinsky is closed** in Reminders. Windows needs permission to show notifications. Quiet hours and sleep can delay or suppress them. The next 64 distinct times are scheduled. Only the next alert of each repeating reminder is pending until you mark it done.
- Open **Writing progress** beside the word count to set a local goal. Use Kandinsky's move or rename commands to keep that goal and reading position with the file.
- **F1 → Import Notes** copies exports into your current vault. To import a Notion workspace, export Markdown and CSV with files and subpages. When copying an Obsidian vault, selecting the folder excludes its hidden settings before upload. A ZIP goes to a server workspace whole. Check for private information before selecting one. Verify links, files and databases before depending on an import.

[First-run guide](FIRST-RUN.md) · [Known limitations](../ROADMAP.md) · [Compatibility](COMPATIBILITY.md) · [Privacy](../PRIVACY.md) · [Report a bug](https://github.com/antimajorana/Kandinsky/issues/new?template=bug.yml)
