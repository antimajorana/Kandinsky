import { stringify } from "yaml";
import { api } from "./api";
import type { SpecOf } from "./panes";

export interface Material {
  note: string | null;
  properties: Record<string, unknown>;
  incoming: string[];
  outgoing: string[];
  size: number;
  mtime: number;
}
export interface MaterialEdit {
  path: string;
  note: string | null;
  base?: string;
  key: string;
  value: unknown;
  expected: unknown;
  remove?: boolean;
}
export interface MovePreview {
  links: number;
  notes: string[];
  samples: { note: string; from: string; to: string }[];
}

export function materialsPane(folder: string, project?: string, select?: string): SpecOf<"explorer"> {
  return { kind: "explorer", source: "vault", place: "", path: folder, materials: true, project, select };
}

/** The preview and the saved Base run exactly the same query. Never enumerate paths in the saved file. */
export function materialBase(folder: string, recursive: boolean, project?: string, search?: string) {
  return stringify({
    fileSource: { folder, recursive, ...(project && { project }), ...(search && { search }) },
    properties: { status: { format: "status" } },
    views: [{ type: "table", name: "Materials", order: ["file.name", "file.folder", "status", "source", "file.mtime", "projects"] }],
  });
}

export function readMaterial(path: string) { return api.material(path); }

export async function writeMaterial(path: string, record: Material, key: string, value: unknown, base?: string, remove = false) {
  await api.editMaterial({ path, note: record.note, key, value, base, expected: record.properties[key] ?? null, remove });
}

export function projectsOf(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).filter((s): s is string => typeof s === "string" && !!s);
}
