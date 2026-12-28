import { stringify } from "yaml";
import { api } from "./api";
import { loadSheet } from "./csv/io";
import { numericColumns, toNum } from "./csv/parse";
import { valuesOf } from "./csv/formula";
import { readMaterial } from "./materials";
import { dirOf, IMAGE_RE } from "./paths";
import { WIKI, splitFrontmatter } from "./property-model";
import { resolveLink, vaultReady } from "./vault";

const TABLE = /\.(csv|tsv|tab|dat)$/i;

export interface ComparisonRecord {
  path: string;
  note: string | null;
  properties: Record<string, unknown>;
  figures: string[];
  tables: string[];
  failed: boolean;
}

function localLink(target: string, from: string, wiki: boolean): string | null {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) return null;
  return resolveLink(target, dirOf(from), wiki);
}

export function propertyLink(value: unknown, from: string, key: string): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  const wiki = WIKI.exec(text.replace(/^!/, ""));
  return wiki ? localLink(wiki[1], from, true) : /^source$/i.test(key) ? localLink(text, from, false) : null;
}

export async function readComparisonRecord(path: string): Promise<ComparisonRecord> {
  await vaultReady();
  const record: ComparisonRecord = { path, note: null, properties: {}, figures: [], tables: [], failed: false };
  const add = (file: string | null) => {
    if (!file) return;
    const files = IMAGE_RE.test(file) ? record.figures : TABLE.test(file) ? record.tables : null;
    if (files && !files.includes(file)) files.push(file);
  };
  add(path);
  try { Object.assign(record, await readMaterial(path)); }
  catch { record.failed = true; }
  const from = record.note ?? path;
  for (const [key, property] of Object.entries(record.properties)) {
    for (const value of Array.isArray(property) ? property : [property]) {
      add(propertyLink(value, from, key));
      if (typeof value === "string" && (TABLE.test(value.trim()) || IMAGE_RE.test(value.trim()))) {
        add(localLink(value.trim(), from, false));
      }
    }
  }
  if (!record.note) return record;
  const note = await api.file(record.note).catch(() => null);
  if (!note) return record;
  const { md } = await import("./markdown");
  for (const block of md.parse(splitFrontmatter(note.text).body, {})) {
    for (const token of block.children ?? []) {
      if ((token.type === "wikilink" || token.type === "wiki_embed") && typeof token.meta?.target === "string")
        add(localLink(token.meta.target, from, true));
      if (token.type === "image" || token.type === "link_open") {
        const href = token.attrGet(token.type === "image" ? "src" : "href");
        if (typeof href === "string") add(localLink(href, from, false));
      }
    }
  }
  return record;
}

export function propertyText(value: unknown): string {
  return typeof value === "object" && value !== null
    ? stringify(value, { collectionStyle: "flow", sortMapEntries: true, lineWidth: 0 }).trim()
    : String(value);
}

function propertyIdentity(value: unknown, record: ComparisonRecord, key: string): string {
  if (Array.isArray(value)) return JSON.stringify(value.map((item) => propertyIdentity(item, record, key)));
  const target = propertyLink(value, record.note ?? record.path, key);
  if (target && typeof value === "string") {
    const fragment = (WIKI.exec(value.trim().replace(/^!/, ""))?.[1] ?? value).split("#")[1];
    return `link:${target}${fragment ? `#${fragment}` : ""}`;
  }
  return `${typeof value}:${propertyText(value)}`;
}

export function compareProperties(records: ComparisonRecord[]) {
  const keys = new Set(["status", "source"]);
  for (const record of records) Object.keys(record.properties).forEach((key) => keys.add(key));
  return [...keys].map((key) => {
    const values = records.map((record) => Object.hasOwn(record.properties, key) ? record.properties[key] : undefined);
    const differs = !records.some((record) => record.failed)
      && new Set(values.map((value, i) => propertyIdentity(value, records[i], key))).size > 1;
    return { key, values, differs };
  });
}

export interface ComparisonTable {
  path: string;
  record: string;
  rows: string[][];
  columns: Map<string, number>;
}

export async function readComparisonTable(path: string, record: string): Promise<ComparisonTable> {
  const { sheet } = await loadSheet(path);
  const rows = valuesOf(sheet.rows);
  const numeric = rows === sheet.rows ? sheet.numeric : numericColumns(sheet.header.length, rows);
  const columns = new Map<string, number>();
  sheet.header.forEach((name, i) => { if (numeric[i]) columns.set(name, i); });
  return { path, record, rows, columns };
}

export function commonColumns(tables: ComparisonTable[]): string[] {
  if (tables.length < 2) return [];
  return [...tables[0].columns.keys()].filter((name) => tables.every(({ columns }) => columns.has(name)));
}

/** Use the first shared column when it is a sweep in every table, as in the table pane's plot. */
export function suggestComparisonXAxis(tables: ComparisonTable[], columns: string[]): string | null {
  if (columns.length < 2) return null;
  const name = columns[0];
  const isSweep = tables.every(({ rows, columns }) => {
    const column = columns.get(name)!;
    let last = -Infinity, count = 0;
    for (const row of rows) {
      const current = toNum(row[column] ?? "");
      if (!Number.isFinite(current)) continue;
      if (current <= last) return false;
      last = current;
      count++;
    }
    return count > 2;
  });
  return isSweep ? name : null;
}

const WIDTH = 720, HEIGHT = 222, LEFT = 67, RIGHT = 24, TOP = 12, BOTTOM = 29;

export const comparisonPlotSize = { width: WIDTH, height: HEIGHT, left: LEFT, right: WIDTH - RIGHT, top: TOP, bottom: HEIGHT - BOTTOM };
export const formatPlotNumber = (n: number) => !Number.isFinite(n) ? "—" : String(+n.toPrecision(6));

export function plotTables(tables: ComparisonTable[], xName: string | null, yName: string) {
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  const lines = tables.map((table) => {
    const xIndex = xName === null ? undefined : table.columns.get(xName);
    const yIndex = table.columns.get(yName)!;
    let min = Infinity, max = -Infinity, count = 0;
    const points = table.rows.map((row, i) => {
      const x = xIndex === undefined ? i + 1 : toNum(row[xIndex] ?? "");
      const y = toNum(row[yIndex] ?? "");
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      xMin = Math.min(xMin, x); xMax = Math.max(xMax, x);
      min = Math.min(min, y); max = Math.max(max, y);
      count++;
      return { x, y };
    });
    yMin = Math.min(yMin, min); yMax = Math.max(yMax, max);
    return { table, min, max, count, points };
  });
  if (yMin === Infinity) return null;
  const position = (value: number, min: number, max: number) => min === max ? .5
    : Number.isFinite(max - min) ? (value - min) / (max - min)
    : (value / 2 - min / 2) / (max / 2 - min / 2);
  const axis = (min: number, max: number, start: number, end: number) => (min === max ? [.5] : [0, .25, .5, .75, 1])
    .map((t) => ({ at: start + (end - start) * t, label: formatPlotNumber(min * (1 - t) + max * t) }));
  const x = (n: number) => LEFT + position(n, xMin, xMax) * (WIDTH - LEFT - RIGHT);
  const y = (n: number) => HEIGHT - BOTTOM - position(n, yMin, yMax) * (HEIGHT - TOP - BOTTOM);
  return {
    xTicks: axis(xMin, xMax, LEFT, WIDTH - RIGHT),
    yTicks: axis(yMin, yMax, HEIGHT - BOTTOM, TOP),
    series: lines.map(({ points, ...line }) => ({ ...line, ...plotLine(points, x, y) })),
  };
}

type Point = { x: number; y: number };

function plotLine(points: (Point | null)[], x: (n: number) => number, y: (n: number) => number) {
  const samples: { point: Point; segment: number }[] = [];
  const bucketSize = Math.ceil(points.length / 700);
  let segment = 0;
  let bucket: { first: number; last: number; low: number; high: number } | null = null;
  const segments = new Map<number, number>();
  const flush = () => {
    if (!bucket) return;
    const indices = [...new Set([bucket.first, bucket.low, bucket.high, bucket.last])].sort((a, b) => a - b);
    for (const i of indices) samples.push({ point: points[i]!, segment: segments.get(i)! });
    segments.clear();
    bucket = null;
  };
  points.forEach((point, i) => {
    if (i % bucketSize === 0) flush();
    if (!point) { segment++; return; }
    if (!bucket) bucket = { first: i, last: i, low: i, high: i };
    segments.set(i, segment);
    bucket.last = i;
    if (point.y < points[bucket.low]!.y) bucket.low = i;
    if (point.y > points[bucket.high]!.y) bucket.high = i;
  });
  flush();
  const commands: string[] = [], dots: Point[] = [];
  samples.forEach(({ point, segment }, i) => {
    const px = x(point.x), py = y(point.y);
    const connected = samples[i - 1]?.segment === segment;
    if (!connected && samples[i + 1]?.segment !== segment) dots.push({ x: px, y: py });
    else commands.push(`${connected ? "L" : "M"}${px.toFixed(2)},${py.toFixed(2)}`);
  });
  return { line: commands.join(""), dots };
}
