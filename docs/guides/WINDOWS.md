# Kandinsky 1.3 for Windows

[Windows x64 installer](https://github.com/antimajorana/Kandinsky/releases/download/v1.3.0/Kandinsky_1.3.0_x64-setup.exe) · [SHA-256 checksum](https://github.com/antimajorana/Kandinsky/releases/download/v1.3.0/SHA256SUMS.txt) · [Release notes](https://github.com/antimajorana/Kandinsky/releases/tag/v1.3.0)

## Installing or upgrading

1. **Save your work, back up your vault and close Kandinsky.** Include hidden files in the backup. The regular and beta builds share the installation and local profile. Keep the existing profile if you want to keep local preferences and reminders.
2. Download the setup program from the official release. The other archives are optional plugins. Read the signature status in the release notes. Windows may warn about an unsigned installer.
3. To check the file, open PowerShell in your Downloads folder and run `Get-FileHash .\Kandinsky_1.3.0_x64-setup.exe`. Compare the complete result with the checksum above. You can also use GitHub CLI to check the build provenance with `gh attestation verify .\Kandinsky_1.3.0_x64-setup.exe --repo antimajorana/Kandinsky`. Run only software you trust.
4. Run the installer. Windows may need Internet access to install the WebView2 runtime. After upgrading, open **Settings → About & feedback** and confirm the version. Check your notes and attachments before removing older copies.
5. To get future releases, go to **Settings → About & feedback → Check for updates**. Select **Download and verify** to get a new installer. **Show in folder** checks the saved file again and selects it in Explorer. Save your work and close Kandinsky before running setup.
6. For automatic downloads, enable **Check weekly** and then **Download automatically**. Both start off. The app checks while running. Turning off weekly checks also turns off automatic downloads. Download verification checks the bytes published on GitHub. Windows separately checks the publisher when you run the installer.

## Getting comfortable

- On your first visit, choose **Try a sample note** or open a folder. With **Ctrl+P**, find a note by name. Press **F1** to find a command.
- Arrange tabs, splits and the sidebar. Press **Ctrl+Alt+W** to save that layout. Press Enter to accept the suggested name or type your own. Use the same shortcut later to switch layouts or create another.
- In **F1 → Recovery Center**, find a file and compare versions. Select the changes you want to restore and review the result before saving. If another window has edited the file, compare again.
- When you rename a Markdown note, choose **Undo** in the notice to reverse the move and update links. This is available when Kandinsky can verify the note and any rewritten notes together within 10 MB. If a file changed or someone reused the old name, Undo leaves your current files in place.
- **Move to Trash** keeps ordinary vault files and folders, including hidden contents, in `.kandinsky/trash` until you restore or remove them. Choose **Undo** immediately, or open **Trash** in the sidebar and expand the date and folder to restore later. If the original name is taken, Undo leaves that item in Trash and **Restore** restores it under a new name. Check the Windows Recycle Bin for earlier deletions or items sent to system Trash.
- In **Recovery Center → Vault backups**, choose a private folder outside the vault, ideally on another drive. This creates a verified, unencrypted ZIP of saved files, including hidden files. Links, Git metadata and Kandinsky’s internal folders are skipped. Save edits and pause large imports first. Keep a separate copy of the complete folder for settings, plugin files and history.
- Daily backups are optional on each device. Kandinsky checks periodically while the vault is running and keeps the last seven automatic copies. Manual copies stay until you remove them. Use **Verify ZIP** to check the latest copy. For recovery, extract the ZIP into an empty folder, open it as a new vault and check the files before replacing anything.
- To check a plugin problem, save your work and choose **Settings → Extensions → Installed → Pause UI plugins**. Use **Resume UI plugins** to reload with your usual choices. Helpers and scheduled tools continue running.
- If a startup script prevents you from reaching Settings, quit Kandinsky completely, including its tray process. From the installation directory, run `.\kandinsky-app.exe --pause-ui-plugins` in PowerShell. This affects the first local vault window only.
- Choose **Settings → Appearance → My themes** to save and share a custom look. The theme file includes its name and appearance options. Check the name before sharing.
- Every desktop theme has the same slim icon rail beside **Files**. Hover over an icon to see its name. Collapse the sidebar to keep the shortcuts within reach while you write. **Settings → Appearance** lets you change the look without moving files or rearranging the shortcuts.
- **Home** opens with quick capture, recent work and tasks. Expand **More on Home** for the other sections. Your customized Home file stays as you designed it.
- **Inbox** gathers loose notes and captures. **Notifications** shows alerts and reminders. For a reminder while the app is closed, turn on **Windows alerts when Kandinsky is closed** in Reminders. Windows needs permission to show notifications. Quiet hours and sleep can delay or suppress them. The next 64 distinct times are scheduled. Only the next alert of each repeating reminder is pending until you mark it done.
- Open **Writing progress** beside the word count to set a local goal. Use Kandinsky's move or rename commands to keep that goal and reading position with the file.
- **F1 → Import Notes** copies exports into your current vault. To import a Notion workspace, export Markdown and CSV with files and subpages. When copying an Obsidian vault, selecting the folder excludes its hidden settings before upload. A ZIP goes to a server workspace whole. Check for private information before selecting one. Verify links, files and databases before depending on an import.

[First-run guide](FIRST-RUN.md) · [Known limitations](../ROADMAP.md) · [Compatibility](COMPATIBILITY.md) · [Privacy](../PRIVACY.md) · [Report a bug](https://github.com/antimajorana/Kandinsky/issues/new?template=bug.yml)
