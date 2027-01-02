# Everyday quality checks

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

- Edit the same file from two windows, including an external save with a matching timestamp. Keep both versions and compare the results. Repeat a move, rename, workspace update and Base edit with an intervening change.
- With an unsaved edit, wait for a draft checkpoint. Interrupt the renderer during a pending save. Reopen, inspect recovery and compare the saved file with the draft. The last keystrokes before a checkpoint can still be lost.
- On Windows, install over a previous version with Kandinsky closed. Check sample files and preferences. Make a backup, verify it, extract into an empty folder and open it as a new vault. Compare file hashes and follow a link. Check rollback on a separate test profile. The [Windows guide](WINDOWS.md) lists backup exclusions.
- Verify that an update cannot run a downloaded installer without an explicit action. Check the published checksum and signature status.
- On the Windows build, check that an open terminal, a second vault window or a failed save stops installation. Decline the native prompt and return to the editor. On a disposable profile, accept it and finish the interactive install.

## Performance targets

The browser tests report both the original end-to-end times and the renderer's first frame with an editor. The original measurements include browser automation and visibility polling. Compare like measurements across builds. Repeated opens and tab switches report the median and 90th percentile across ten operations.

| Operation | Target |
| --- | --- |
| Cold launch to Home | Under 2 seconds |
| Open a note | Under 100 ms |
| Switch tabs | Under 50 ms |
| Search an indexed vault | Under 150 ms |
| Median keydown to next animation frame | Under 16 ms |
| Scroll the file tree | 60 frames per second on a 60 Hz display |
| Idle CPU | Under 1% |

Use the [development guide](DEVELOPING.md) to reproduce both performance tests. The 10,000-file scenario includes real disk reads, indexing and a save. Calendar reminders are off in this fixture so a background date search cannot warm the index. It samples Chromium main-thread work at idle. Measure whole-process CPU separately on the installed desktop. The 50,000-entry scenario uses synthetic responses to isolate the file tree and tab behavior. For a long run, inspect latency, heap and retained nodes over time.

Report misses even if the regression tests pass. Compare like hardware, build profile and power mode. A frame callback precedes painting, and headless browser timing cannot establish smoothness on a physical display.
