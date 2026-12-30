import type { BaseField } from "./gen/BaseField";
import type { JsonValue } from "./gen/serde_json/JsonValue";

export type PreviewRow = {path:string; issues:string[]; edit?:{mtime:number; original:string; next:string; before:Record<string,unknown>; after:Record<string,unknown>}};
export type BaseEditRow = { path: string; values?: Record<string, JsonValue> };

export function typed(raw:string, field?:Pick<BaseField, "key" | "kind">):JsonValue {
  if (!raw.trim()) return null;
  switch (field?.kind) {
    case "number": case "rating":
      if (!Number.isFinite(Number(raw))) throw Error(field.key + " needs a number");
      return Number(raw);
    case "bool": {
      const value = raw.trim().toLowerCase();
      if (value !== "true" && value !== "false") throw Error(field.key + " needs true or false");
      return value === "true";
    }
    case "list": case "tags": case "links": {
      if (raw.startsWith("[")) {
        try {
          const items: JsonValue = JSON.parse(raw);
          if (Array.isArray(items)) return items;
        } catch { /* Plain lists may start with a wikilink. */ }
      }
      return raw.split(",").map(s=>s.trim()).filter(Boolean);
    }
    default: return raw;
  }
}
