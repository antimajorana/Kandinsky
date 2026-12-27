# Five open-source workspaces compared with Kandinsky

For a research vault, a useful test is whether a journal entry can become evidence for a claim, a section in a manuscript or a row in a database without maintaining separate copies. The following comparison uses the linked repositories and API sources. It covers design patterns, without claiming full feature parity or a hands-on benchmark.

| Project | Relevant pattern | Implication for Kandinsky |
| --- | --- | --- |
| [SilverBullet](https://github.com/silverbulletmd/silverbullet#readme) | It distributes space scripts, page templates and slash templates as libraries. | Keep reusable workflows in optional tools. The Journal remains useful without the writing plugin. |
| [Logseq](https://github.com/logseq/logseq/blob/master/libs/src/LSPlugin.user.ts#L441) | Plugins can contribute palette and slash commands. | Make commands the entry point for infrequent actions. QuickAdd choices marked as commands appear in F1 without adding buttons. |
| [SiYuan](https://github.com/siyuan-note/siyuan#readme) | It supports references to individual blocks and two-way links. [Plugin hooks](https://github.com/siyuan-note/siyuan/blob/master/app/src/plugin/index.ts#L187) cover unloading and adding commands. | Preserve precise heading and block targets. A manuscript can include a single section while its source stays editable. Disabling writing tools leaves the underlying notes readable. |
| [AppFlowy](https://github.com/AppFlowy-IO/AppFlowy#readme) | Task and project databases include row pages with comments. | Keep the Base row linked to its full note. Use a short form for capture and the note for discussion and evidence. Test relations and formulas separately during a Notion migration. |
| [AFFiNE](https://github.com/toeverything/AFFiNE#readme) | Documents and the whiteboard can use the same building blocks. | A useful future extension would show a linked source paragraph on a canvas with navigation back to the original. Kandinsky currently checks Canvas file links and supports section embeds in drafts. |

## Compatibility decisions

The [Obsidian sample plugin](https://github.com/obsidianmd/obsidian-sample-plugin) is a useful reference for the host API expected by community plugins. Kandinsky uses its own registration and file APIs. It reads supported data formats through adapters. The distinction matters for executable templates and scripts.

QuickAdd's [capture fields](https://github.com/chhoumann/quickadd/blob/master/src/types/choices/ICaptureChoice.ts), [position rules](https://github.com/chhoumann/quickadd/blob/master/src/utils/captureAction.ts#L59), [template destinations](https://github.com/chhoumann/quickadd/blob/master/src/types/choices/ITemplateChoice.ts) and [nested choices](https://github.com/chhoumann/quickadd/blob/master/src/types/choices/IMultiChoice.ts) inform the adapter. One important detail is that the historical `prepend` option means insertion at the **bottom**. The adapter checks for a concurrent edit after showing a preview.

For a migration test, use a copy of the vault. Compare one filtered task list against [Obsidian Tasks](https://github.com/obsidian-tasks-group/obsidian-tasks), one Dataview table, one folder template and one nested capture. Confirm the results and file destinations before moving active work. See the [compatibility guide](COMPATIBILITY.md#obsidian-adapters).
