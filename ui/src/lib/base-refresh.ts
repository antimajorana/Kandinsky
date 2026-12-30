import type { BaseResult } from "./gen/BaseResult";
import type { BaseRow } from "./gen/BaseRow";

// API responses are plain JSON. Compare every value, including raw edit data and nested
// relations, so two rows that happen to look the same can still require an editor update.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(b, key) || !same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false;
  }
  return true;
}

/** Reuse unchanged rows across edits, including rows that moved in a sorted view. Always
 *  follow the core's new order, membership, dependent values, counts and summaries. */
export function reconcileBase(previous: BaseResult | null, next: BaseResult): BaseResult {
  if (!previous) return next;
  for (let i = 0; i < next.views.length; i++) {
    const view = next.views[i];
    const old = previous.views[i];
    if (!old || old.name !== view.name || old.kind !== view.kind) continue;
    let unchanged = old.rows.length === view.rows.length;
    let byPath: Map<string, BaseRow> | undefined;
    for (let j = 0; j < view.rows.length; j++) {
      const row = view.rows[j];
      let prior = old.rows[j];
      if (prior?.path !== row.path) {
        unchanged = false;
        byPath ??= new Map(old.rows.map(r => [r.path, r]));
        const found = byPath.get(row.path);
        if (!found) continue;
        prior = found;
      }
      if (same(prior, row)) view.rows[j] = prior;
      else unchanged = false;
    }
    if (unchanged) view.rows = old.rows;
    if (same(old.columns, view.columns)) view.columns = old.columns;
    if (unchanged && same(old, view)) next.views[i] = old;
  }
  // The watcher often reports the same snapshot just after a write. Skip its entire render.
  return next.views.every((v, i) => v === previous.views[i]) && same(previous, next) ? previous : next;
}
