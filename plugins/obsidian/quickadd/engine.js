// Declarative subset of QuickAdd's Capture, Template and Multi choices. No user code.
const invalid = (message) => { throw Error(message); };
const string = (s) => typeof s === "string" ? s : "";
const on = (x) => x === true || x?.enabled === true;

export function flattenChoices(choices, parents = []) {
  if (!Array.isArray(choices) || parents.length > 12) invalid("Check the groups in QuickAdd data.json.");
  return choices.flatMap(c => {
    const path = [...parents, string(c?.name) || "Unnamed choice"];
    if (c?.type === "Multi") return flattenChoices(c.choices ?? [], path);
    return [{title: path.join(" / "), choice: c, issue: unsupported(c)}];
  });
}

function unsupported(c) {
  if (!["Capture", "Template"].includes(c?.type)) return "Macros, scripts and custom choice types are unavailable.";
  if (on(c.appendLink) || c.copyLinkToClipboard) return "Link insertion or clipboard actions need review.";
  if (c.pickDayCommand || c.dateOrigin && c.dateOrigin !== "now" && c.dateOrigin.kind !== "now") return "Only local dates are supported.";
  if (c.type === "Template") {
    const f = c.folder;
    if (f?.enabled && (f.chooseWhenCreatingNote || f.chooseFromSubfolders || f.createInSameFolderAsActiveFile || !Array.isArray(f.folders) || f.folders.length !== 1)) {
      return "Choose one fixed destination folder in QuickAdd.";
    }
    if (c.discoverExistingNotesBeforeCreate) return "Existing note selection is unavailable.";
  } else {
    if (c.propertyCapture || c.captureToCanvasNodeId || c.eachLine || c.templater?.afterCapture === "wholeFile") {
      return "Only plain Markdown captures are supported.";
    }
    if (on(c.insertAfter) || on(c.insertBefore) || on(c.newLineCapture)) return "Line targeting is unavailable.";
    if (c.captureToActiveFile && !c.prepend && !["top","bottom"].includes(c.activeFileWritePosition)) {
      return "Choose top or bottom in QuickAdd for the active note.";
    }
    if (!c.captureToActiveFile && !string(c.captureTo).trim()) return "A Markdown capture destination is required.";
  }
  return "";
}

function clock(date, pattern) {
  const pad = (n) => String(n).padStart(2,"0");
  const values = {
    YYYY: String(date.getFullYear()), YY: pad(date.getFullYear() % 100),
    MM: pad(date.getMonth()+1), M: date.getMonth()+1, DD: pad(date.getDate()), D: date.getDate(),
    HH: pad(date.getHours()), H: date.getHours(), mm: pad(date.getMinutes()), ss: pad(date.getSeconds()),
  };
  return pattern.replace(/\[[^\]]*\]|YYYY|YY|MM|M|DD|D|HH|H|mm|ss|[A-Za-z]/g, token => {
    if (token.startsWith("[")) return token.slice(1,-1);
    if (!Object.hasOwn(values, token)) invalid("Unsupported date format " + pattern);
    return values[token];
  });
}

export function expand(format, value, now) {
  if (/<%|```\s*(?:js|javascript|quickadd|dataviewjs)\b/i.test(format)) invalid("Script templates cannot run.");
  return format.replace(/\{\{([^{}]*)\}\}|\{\{|\}\}/g, (raw, token) => {
    if (/^(VALUE|NAME)$/i.test(token)) return value;
    const match = /^(DATE|TIME)(?::(.+))?$/i.exec(token);
    if (!match) invalid("Unsupported QuickAdd field " + raw);
    return clock(now, match[2] || (match[1].toUpperCase() === "DATE" ? "YYYY-MM-DD" : "HH:mm"));
  });
}

function notePath(input) {
  const path = string(input).trim();
  if (!path || path.length > 800 || /[\\:*?"<>|\u0000-\u001f]/.test(path) ||
      path.split("/").some(part => !part || part.trim() !== part || part.startsWith(".") || part.endsWith("."))) {
    invalid("Choose a visible Markdown path inside this vault.");
  }
  if (/\.(?:js|ts|json|canvas|base|pdf|excalidraw)$/i.test(path)) invalid("Only Markdown notes are supported.");
  return /\.md$/i.test(path) ? path : path + ".md";
}

function bodyStart(text) {
  if (!/^(?:\uFEFF)?---[ \t]*\r?\n/.test(text)) return text.startsWith("\uFEFF") ? 1 : 0;
  const header = /^(?:\uFEFF)?---[ \t]*\r?\n[\s\S]*?^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(text);
  if (!header) invalid("The note has an unclosed frontmatter block.");
  return header[0].length;
}

// QuickAdd names bottom insertion 'prepend' for historical reasons.
export function insertion(expected, line, bottom) {
  const offset = bottom ? expected.length : bodyStart(expected);
  const newline = expected.includes("\r\n") ? "\r\n" : "\n";
  const prefix = offset && !/[\n\uFEFF]/.test(expected[offset-1]) ? newline : "";
  return { offset, text: prefix + line.replace(/\r?\n/g, newline) + newline };
}

export async function plan(api, c, now = new Date()) {
  const issue = unsupported(c);
  if (issue) invalid(issue);
  const active = api.context()?.active?.path;
  const template = c.type === "Template";
  const make = c.createFileIfItDoesntExist;
  const base = template ? await api.readText(notePath(c.templatePath)) : "";
  const pattern = template ? (c.fileNameFormat?.enabled ? c.fileNameFormat.format : "{{VALUE}}") : c.captureToActiveFile ? "" : c.captureTo;
  const format = template ? base : c.format?.enabled ? c.format.format : "{{VALUE}}";
  if (typeof pattern !== "string" || typeof format !== "string") invalid("Invalid choice format.");
  const needsValue = /\{\{(?:VALUE|NAME)\}\}/i.test(pattern + format);
  const value = needsValue ? await api.input(c.name, {hint: template ? "New note name" : "Text to capture", ok: "Preview"}) : "";
  if (value === null) return null;
  if (/\{\{(?:VALUE|NAME)\}\}/i.test(pattern) && /[\\/]/.test(value)) invalid("Enter a name without folders.");
  const folder = template && c.folder?.enabled ? string(c.folder.folders[0]).replace(/\/$/,"") : "";
  if (!template && c.captureToActiveFile && !/\.md$/i.test(active || "")) invalid("Open a Markdown note first.");
  const path = notePath(!template && c.captureToActiveFile ? active : (folder ? folder + "/" : "") + expand(pattern,value,now));
  const exists = await api.exists(path);
  const content = expand(format,value,now);
  if (template) {
    if (exists) invalid("That note already exists. Choose a different name.");
    return {path, text: content, create: true, action:"Create"};
  }
  if (!content.trim()) invalid("The capture is empty.");
  if (!exists && (c.captureToActiveFile || !on(make))) invalid("Destination missing. Enable file creation in QuickAdd or create the note first.");
  let expected = exists ? await api.readText(path) : "";
  if (!exists && make?.createWithTemplate) {
    expected = expand(await api.readText(notePath(make.template)), value, now);
  }
  const bottom = c.captureToActiveFile && c.activeFileWritePosition === "top" ? false : !!c.prepend || !!c.captureToActiveFile && c.activeFileWritePosition === "bottom";
  const {offset,text} = insertion(expected, (c.task ? "- [ ] " : "") + content, bottom);
  if (!exists) return {path, text:expected.slice(0,offset) + text + expected.slice(offset), create:true, action:"Create"};
  return {path, expected, offset, text, create:false, action:bottom ? "Append to" : "Insert at top of"};
}
