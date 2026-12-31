// A tag travels with a note through moves and stays meaningful in any Markdown editor.
// The Base is written once. The owner can change its columns, views and filters.
import { api } from "./api";
import { open, openPath } from "./dock";
import { pick } from "./palette.svelte";
import { toast } from "./state.svelte";
import { errText } from "./text";

const path = ".kandinsky/evergreen.base";
const source = `filters:
  and:
    - file.ext == "md"
    - file.hasTag("evergreen")
properties:
  file.mtime:
    displayName: Edited
  formula.connections:
    displayName: Links
formulas:
  connections: file.links.length + file.backlinks.length
views:
  - type: table
    name: Evergreen
    order: [file.name, file.folder, formula.connections, file.mtime]
    sort:
      - property: file.mtime
        direction: DESC
  - type: table
    name: Needs links
    filters:
      and:
        - file.links.isEmpty()
        - file.backlinks.isEmpty()
    order: [file.name, file.tags, file.mtime]
  - type: table
    name: Revisit
    order: [file.name, file.mtime, formula.connections]
    sort:
      - property: file.mtime
        direction: ASC
`;

export function newEvergreen(): void {
  pick({
    placeholder: "What idea do you want to keep?", tag: "Evergreen", icon: "file-text",
    items: [], typed: (title) => `Create “${title}”`,
    onpick: async (title) => {
      try {
        const note = await api.newNote({ title, text: "\n#evergreen\n\n## In my own words\n\n\n## Related ideas\n" });
        openPath(note.path, Math.max(1, note.line - 2));
      } catch (e) { toast("Could not create evergreen note", errText(e), "error"); }
    },
  });
}

export async function showEvergreen(): Promise<void> {
  try {
    if (!(await api.exists(path))) await api.createFile(path, source);
    open({ kind: "base", path });
  } catch (e) { toast("Could not open evergreen notes", errText(e), "error"); }
}
