import { test, expect } from "@playwright/test";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { headingAt, mapHeadings } from "../src/lib/editor/heading-map";
import { extractTocHeadings, fencedLinesOf, richBlocksExtension } from "../src/lib/editor/rich-blocks";
import { noteHeadings } from "../src/lib/note-anchor";

// Headings carried over an edit must equal a fresh scan, or the edit must ask for one.
const scan = (s: EditorState) => noteHeadings(s.doc.iterLines()).map((h) => ({ level: h.level, text: h.text, line: h.i + 1 }));
const doc = "# A\ntext\n\n## B\nmore\n```\n# not\n```\n### C\n";

test("the section follows each edit without copying the outline for ordinary typing", () => {
  const state = EditorState.create({doc: "intro\n# Start\nword\n## Middle\nline one\nline two\n# End"});
  const heads = scan(state);
  expect(headingAt(heads, 1)).toBeUndefined();
  expect(headingAt(heads, 2)).toBe(heads[0]);
  expect(headingAt(heads, 6)).toBe(heads[1]);
  expect(headingAt(heads, 7)).toBe(heads[2]);
  const typed = state.update({changes:{from:state.doc.line(3).to, insert:"s"}});
  expect(mapHeadings(heads, state.doc, typed.changes, typed.newDoc)).toBe(heads);
  const moved = state.update({changes:[
    {from: state.doc.line(3).from, insert: "\n"},
    {from: state.doc.line(5).to, to: state.doc.line(6).from},
  ]});
  expect(mapHeadings(heads, state.doc, moved.changes, moved.newDoc)).toEqual(scan(moved.state));
});

test("an edit of plain text moves the headings; one touching a mark asks for a rescan", () => {
  const s0 = EditorState.create({ doc });
  const carry = (spec: TransactionSpec) => {
    const tr = s0.update(spec);
    return { got: mapHeadings(scan(s0), s0.doc, tr.changes, tr.newDoc), want: scan(tr.state) };
  };
  for (const spec of [{ changes: { from: 5, insert: "x\ny\nz" } }, { changes: { from: 4, to: 9 } }, { changes: { from: 19, insert: "\n\n" } }]) {
    const { got, want } = carry(spec);
    expect(got).toEqual(want);
  }
  expect(carry({ changes: { from: 5, insert: "# new\n" } }).got).toBeNull(); // a heading typed
  expect(carry({ changes: { from: 0, to: 1 } }).got).toBeNull(); // a heading's mark removed
  expect(carry({ changes: { from: 3, to: 4 } }).got).toBeNull(); // a heading's line joined to the next
});

test("an edit that makes or breaks a frontmatter fence asks for a rescan", () => {
  const s0 = EditorState.create({ doc: "--\n# yaml comment\n---\n# Title\n" });
  const tr = s0.update({ changes: { from: 2, insert: "-" } }); // line 1 becomes `---`: a frontmatter now
  expect(mapHeadings(scan(s0), s0.doc, tr.changes, tr.newDoc)).toBeNull();
  expect(scan(tr.state).map((h) => h.text)).toEqual(["Title"]);
});

test("folds and the contents card follow edits to text, headings and fence boundaries", () => {
  const initial = "---\n# YAML\n---\n# Start\nbody\n~~~\n## Example\n~~~\n## Last\nend";
  let state = EditorState.create({ doc: initial, extensions: richBlocksExtension() });
  const edit = (line: number, replacement: string) => {
    const { from, to } = state.doc.line(line);
    state = state.update({ changes: { from, to, insert: replacement } }).state;
    const fresh = EditorState.create({ doc: state.doc.toString() });
    expect(extractTocHeadings(state)).toEqual(extractTocHeadings(fresh));
    expect(fencedLinesOf(state)).toEqual(fencedLinesOf(fresh));
  };
  const original = extractTocHeadings(state);
  expect(original.map(h => h.title)).toEqual(["Start", "Last"]);
  edit(5, "a longer paragraph");
  expect(extractTocHeadings(state)).toBe(original);
  edit(5, "## A new section");
  edit(6, "~~");
  edit(8, "~~");
  edit(3, "--- changed");
  edit(1, "plain\ntext");
  edit(5, "heading removed");
  edit(1, "---\n---");
  expect(extractTocHeadings(EditorState.create({ doc: "---\nkey: value\n---" }))).toEqual([]);
});
