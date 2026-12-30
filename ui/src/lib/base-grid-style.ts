import { isMap, isSeq, parseDocument, type YAMLMap } from "yaml";
import type { BaseCell } from "./gen/BaseCell";

export const conditions = {
  equals: "Equals",
  contains: "Contains",
  greater: "Greater than",
  less: "Less than",
  empty: "Is empty",
} as const;
export const tones = { green: "Green", amber: "Amber", red: "Red", accent: "Accent" } as const;
export type Condition = keyof typeof conditions;
export type Tone = keyof typeof tones;
export interface CellRule { column: string; condition: Condition; value: string; tone: Tone }
export interface GridStyle { frozenThrough?: string; rules: CellRule[] }
export type GridStyleEdit = { frozenThrough: string | null } | { column: string; rule: CellRule | null };

const key = "kandinskyGrid";
const mapping = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const validRule = (v: unknown): v is CellRule => mapping(v) && typeof v.column === "string" &&
  typeof v.condition === "string" && Object.hasOwn(conditions, v.condition) &&
  typeof v.value === "string" && typeof v.tone === "string" && Object.hasOwn(tones, v.tone);

function viewNode(doc: ReturnType<typeof parseDocument>, view: string) {
  const views = doc.get("views", true);
  if (!isSeq(views)) return;
  const maps = views.items.filter(isMap);
  return maps.find(v => v.get("name") === view) ??
    maps.find(v => !v.has("name") && (v.get("type") ?? "table") === view);
}

function readStyle(value: unknown): GridStyle {
  if (!mapping(value)) return { rules: [] };
  return {
    frozenThrough: typeof value.frozenThrough === "string" ? value.frozenThrough : undefined,
    rules: Array.isArray(value.rules) ? value.rules.filter(validRule) : [],
  };
}

export function gridStyle(text: string, view: string): GridStyle {
  const doc = parseDocument(text);
  const node = !doc.errors.length && viewNode(doc, view);
  const style = node ? node.get(key, true) : undefined;
  return readStyle(isMap(style) ? style.toJSON() : undefined);
}

export function editGridStyle(text: string, view: string, edit: GridStyleEdit): string {
  const doc = parseDocument(text);
  if (doc.errors.length) throw Error("The Base contains invalid YAML.");
  const node = viewNode(doc, view);
  if (!node) throw Error("This Base view changed. Reopen it before editing its display.");
  const current = node.get(key, true);
  if (node.has(key) && !isMap(current)) throw Error("The Base view’s kandinskyGrid setting is not a map.");
  const style: YAMLMap = isMap(current) ? current : doc.createNode({});
  if ("frozenThrough" in edit) {
    if (edit.frozenThrough) style.set("frozenThrough", edit.frozenThrough);
    else style.delete("frozenThrough");
  } else {
    const raw = style.get("rules");
    if (style.has("rules") && !Array.isArray(raw) && !isSeq(raw)) throw Error("The Base view’s formatting rules are not a list.");
    const previous: unknown[] = isSeq(raw) ? raw.toJSON() : Array.isArray(raw) ? raw : [];
    const rules = previous.filter(rule => !mapping(rule) || rule.column !== edit.column);
    if (edit.rule) rules.push(edit.rule);
    if (rules.length) style.set("rules", doc.createNode(rules));
    else style.delete("rules");
  }
  if (style.items.length) node.set(key, style);
  else node.delete(key);
  const output = doc.toString();
  return text.includes("\r\n") ? output.replaceAll("\n", "\r\n") : output;
}

export function cellText(cell: BaseCell): string {
  switch (cell.t) {
    case "null": return "";
    case "list": return cell.items.map(cellText).join(", ");
    case "date": case "link": return cell.text;
    default: return String(cell.value);
  }
}

export function matchesRule(cell: BaseCell, rule: CellRule): boolean {
  if (rule.condition === "empty") {
    return cell.t === "null" || (cell.t === "text" && !cell.value.trim()) || (cell.t === "list" && !cell.items.length);
  }
  if (rule.condition === "greater" || rule.condition === "less") {
    if (cell.t !== "num" || !rule.value.trim()) return false;
    const value = Number(rule.value);
    return Number.isFinite(value) && (rule.condition === "greater" ? cell.value > value : cell.value < value);
  }
  if (cell.t === "null") return false;
  const text = cellText(cell).toLowerCase(), value = rule.value.trim().toLowerCase();
  return rule.condition === "equals" ? text.trim() === value : value !== "" && text.includes(value);
}
