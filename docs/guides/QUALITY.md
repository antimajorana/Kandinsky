# Kandinsky release checklist

Use this list with the [CI runs](https://github.com/antimajorana/Kandinsky/actions/workflows/ci.yml) and [Windows builds](https://github.com/antimajorana/Kandinsky/actions/workflows/release.yml) for the exact revision under review. Record failures and untested items separately. This list describes the checks. The workflow summary and logs contain each run's results.

## Before merging

- [ ] Run the repository gate. Review every failure, retry and skipped check. The browser reporter lists skip reasons by file and line and rejects unexplained skips. Some checks require private fixtures, optional tools or particular display hardware. Performance checks run separately. Extended endurance testing is opt-in.
- [ ] Open a new vault, write and link two notes, search by name and content, pin one, close and reopen. Check a custom workspace, a Base, a move, a rename, undo and restoration from Trash.
- [ ] Import sample Markdown and database exports. Check attachments, internal links, repeated imports, duplicate paths and malformed metadata. Compare copies against originals before discarding anything. [Compatibility limits](COMPATIBILITY.md) apply.
- [ ] Interrupt an edit, reopen a draft and resolve an external change without overwriting it. Check an invalid configuration, a failed extension and startup with UI plugins paused.
- [ ] Review Home, Files, search, editing, a Base, Settings and recovery on narrow and wide screens. Confirm visible keyboard focus, readable labels, useful empty states, Escape and focus return. Check forced colours and reduced motion. Verify that disabled tools disappear and important actions remain discoverable.
- [ ] With each workspace theme, check task names and Space activation in the editor. On the tab strip, confirm that a tab has one keyboard stop and that Delete and the close icon both use the same save checks.

Use a disposable vault with fictional notes and attachments. Keep a second copy for comparison. Record the version, machine, display scaling and theme. Check a narrow window, a maximized window and 200% scaling. Repeat keyboard tasks with reduced motion and high contrast.

## Keep the interface small

| Area | Keep visible | Show on demand |
| --- | --- | --- |
| Navigation | Icon rail, file tree, open tabs | Named commands and shortcuts through F1, rearrangement through Workspaces |
| Home | Capture, recent work, Focus and remaining tasks | More sections or a customized Home file |
| Writing | Title and document | File operations, page history and optional tools |
| Workspaces | Saved or imported arrangements | New name and per-layout actions |
| Settings | Search and common choices | Changed options, detailed appearance controls |
| Recovery | Work that might need attention | Backup controls and earlier layouts |

Keep alternate entry points when they serve a distinct interaction, such as a keyboard shortcut for a menu action. Check that they open the same dialog, leave the same selection and return focus when dismissed. Preserve the difference between a vault (a folder), a workspace (a saved arrangement) and a theme (appearance).

## First-use walkthrough

Give a first-time participant the goals in the left column. Keep the checks in the right column for the observer. Time each attempt, record any wrong turns or prompts needed and ask what the participant expected at the first point of confusion. Use sample data and obtain permission before recording. Automated checks and a walkthrough by a developer cannot establish first-time usability.

| Goal | Check |
| --- | --- |
| Write a weekend plan with a task | The file reopens with the same text and the task appears once on Home. |
| Find it by a phrase and link it to a second note | The link opens the intended file even if another folder has a similar name. |
| Organize both notes into a folder | The move preview shows the destinations. Check links and Undo. |
| Add one more item to a Base | The new row and its underlying note agree after reopening. |
| Return to an arrangement of two tabs | The first save only needs a name or Enter. Switching preserves open work. |
| Change the look and undo one preference | The rail remains usable and other choices survive. |
| Recover a deleted note | Try immediate Undo, then repeat from Trash with the original name occupied. |

## Recovery and updates

- Deny clipboard access, try Cut and verify the original selection. Start inserting an attachment, edit an earlier paragraph and check the eventual position. Undo the insertion separately from your typing.
- Select multiple files, clear the selection and press Delete. Confirm that no file is affected. Edit a cell, scroll several screens away, then reopen the backing note. Check a second rapid edit to the same record.
- With a copy of the vault in use, try an invalid configuration edit and compare the file with the original. If the file was damaged by another program, correct it and retry Settings. Confirm that a plugin failing during startup leaves no commands behind.

- Edit the same file from two windows, including an external save with a matching timestamp. Keep both versions and compare the results. Repeat a move, rename, workspace update and Base edit with an intervening change.
- With an unsaved edit, wait for a draft checkpoint. Interrupt the renderer during a pending save. Reopen, inspect recovery and compare the saved file with the draft. The last keystrokes before a checkpoint can still be lost.
- On Windows, install over a previous version with Kandinsky closed. Check sample files and preferences. Make a backup, verify it, extract into an empty folder and open it as a new vault. Compare file hashes and follow a link. Check rollback on a separate test profile. The [Windows guide](WINDOWS.md) lists backup exclusions.
- Verify that an update cannot run a downloaded installer without an explicit action. Check the published checksum and signature status.
- On the Windows build, check that an open terminal, a second vault window or a failed save stops installation. Decline the native prompt and return to the editor. On a disposable profile, accept it and finish the interactive install.

## Performance targets

The search report includes two timings for each query. The full time starts before the automation fills the field. The frame time starts at the input event and ends at the first animation callback with the correct highlighted result in the document. Keep both when reporting results.

The browser tests report both the original end-to-end times and the renderer's first frame with an editor. The original measurements include browser automation and visibility polling. Compare like measurements across builds. Repeated opens and tab switches report the median and 90th percentile across ten operations.

CI runs Chromium on a shared Linux runner with one worker. Three passes measure 10,000 generated notes on disk with calendar scans off and a separate simulated 50,000-entry tree with 4× CPU slowdown. The score uses the middle run for each metric. The summary shows every sample, the design goal and a wider regression limit for variable runner speed. Missing data or a missed regression limit fails the job. A missed design goal stays visible even when the job passes.

| Operation | Goal | Regression limit |
| --- | ---: | ---: |
| Server launch to visible Home | <500 ms | <650 ms |
| First click to editor frame | <100 ms | <160 ms |
| Repeated opens, median | <50 ms | <75 ms |
| First indexed search to visible hit | <100 ms | <175 ms |
| Repeated indexed search, median | <100 ms | <100 ms |
| Typing to frame, 95th percentile | <16 ms | <24 ms |
| Idle renderer busy time | <1% | <1% |
| Switching open tabs, median, 50k | <30 ms | <45 ms |
| Tree scrolling, 50k | ≥60 fps | ≥50 fps |

The limits allow for variation observed on the 1.5 runners. Keep the fixture, sample count and definitions stable when comparing changes. The browser figures exclude native window creation. Idle renderer busy time measures Chromium tasks and excludes other processes. Frame callbacks approximate what reaches the display. Measure Windows launch, whole-app CPU and accessibility separately.

## Reading the test report

Review the reasons for skipped tests on each platform. A skipped case provides no evidence of a pass. Browser performance, long sessions and keyboard diagnostics use separate opt-ins. The crash test needs Chromium. Some checks require tools such as clangd, dictionary data, a slow remote fixture or locally supplied drawings and papers. A scrollbar or drag test can also skip when the geometry is unsuitable.

The regular suite creates small PDFs with direct and named internal links. PDFium can miss a destination in malformed name trees that combine child nodes and entries at the same level. Try PDF.js for such a file. The optional checks with larger papers remain separate.

## Windows distribution

- [ ] On a disposable Windows runner, check the candidate against each pinned installer. After upgrade, open the workspace, verify a backup, extract and reopen the copy. Roll back and compare the program and vault hashes. On the newest fixture, uninstall the candidate, check the vault and backup, then reinstall and reopen.
- [ ] Check that the stable release points to the tested revision. Verify the installer against the published SHA-256, GitHub build attestation and plugin catalogue. Distinguish the Windows publisher signature from build provenance. Disclose an unsigned installer.
- [ ] Manually test updating an existing installation, cancellation, recovery and a clean start under a standard Windows account. Check 100%, 125%, 150% and 200% scaling, keyboard-only navigation, Narrator and high contrast on actual devices.
- [ ] Observe first-time users creating, finding and recovering a note without coaching. Record where they hesitate and whether they finish. Avoid collecting vault contents or personal paths. Report this evidence separately from automated coverage.

See [Windows setup](WINDOWS.md), [known limitations](../ROADMAP.md) and [privacy](../PRIVACY.md).
