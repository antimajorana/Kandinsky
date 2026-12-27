import type { BaseField } from "./gen/BaseField";
import type { JsonValue } from "./gen/serde_json/JsonValue";

export type PreviewRow = {path:string; issues:string[]; edit?:{mtime:number; original:string; next:string; before:Record<string,unknown>; after:Record<string,unknown>}};

export function typed(raw:string, field?:BaseField):JsonValue {
  if (!raw.trim()) return null;
  switch (field?.kind) {
    case "number": case "rating":
      if (!Number.isFinite(Number(raw))) throw Error(field.key + " needs a number");
      return Number(raw);
    case "bool":
      if (!/^(true|false)$/i.test(raw)) throw Error(field.key + " needs true or false");
      return raw.toLowerCase() === "true";
    case "list": case "tags": case "links":
      return raw.split(",").map(s=>s.trim()).filter(Boolean);
    default: return raw;
  }
}
