// Pure helpers for `.kandinsky/trash/<stamp>/<original rel path>` entries (files.rs `trash_slot`).

export const TRASH_STAMP_RE = /^(\d{8}-\d{6}(?:-[^/]+)?)(?:\/(.*))?$/;
const TRASH_PREFIX_RE = /^\.(?:kandinsky|atlas)\/trash\/+/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Separates the vault-trash timestamp folder from the trashed item's original vault-relative path. */
export function splitTrashPath(trashPath: string): { stamp: string | null; origPath: string } {
  const rel = trashPath.replace(TRASH_PREFIX_RE, "");
  const m = TRASH_STAMP_RE.exec(rel);
  if (m) return { stamp: m[1], origPath: m[2] ?? "" };
  return { stamp: null, origPath: rel };
}

/** The original vault-relative path of a trashed item (with `.kandinsky/trash/<stamp>/` removed). */
export function originalPath(trashPath: string): string {
  return splitTrashPath(trashPath).origPath;
}

/** Formats a trash stamp (`20261201-144243`, optionally with `-1` / `-drawings-before-compact`) as a readable date. */
export function formatTrashStamp(stamp: string | null): string {
  if (!stamp) return "";
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\d{2}/.exec(stamp);
  if (!m) return stamp;
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return stamp;
  return `${Number(m[3])} ${month} ${m[4]}:${m[5]}`;
}

/** Subtitle for a trashed item: original parent folder (if any) and deletion time. */
export function trashSubtitle(origPath: string, stamp: string | null): string {
  const slash = origPath.lastIndexOf("/");
  const dir = slash >= 0 ? origPath.slice(0, slash + 1) : "";
  const when = formatTrashStamp(stamp);
  return [dir, when].filter(Boolean).join(" · ");
}
