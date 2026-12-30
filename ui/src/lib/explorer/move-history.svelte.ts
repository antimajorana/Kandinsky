// Vault-specific browser history. The vault's link-aware move remains the only writer of files.
import { ApiError } from "../api";

export type Identity = { size: number; modified: number; kind: "file"; digest: string };
export type Move = { from: string; to: string; identity?: Identity };
export type MoveResult = { completed: Move[]; failed: string[]; occupied?: string[] };
const MAX_BATCHES = 50, MAX_MOVES = 500;
const validPath = (p: unknown): p is string => typeof p === "string" && p.length > 0 && p.length <= 4096 &&
  !p.startsWith("/") && !p.includes("\\") && !/[\u0000-\u001f]/.test(p) && p.split("/").every((s) => !!s && s !== "." && s !== "..");
function validMove(value: unknown): value is Move {
  if (!value || typeof value !== "object") return false;
  const m = value as Move, i = m.identity;
  return validPath(m.from) && validPath(m.to) && m.from !== m.to && (!i ||
    (i.kind === "file" && Number.isSafeInteger(i.size) && i.size >= 0 && Number.isFinite(i.modified) && /^[a-f0-9]{64}$/.test(i.digest)));
}
function validStacks(value: unknown): value is { undo: Move[][]; redo: Move[][] } {
  if (!value || typeof value !== "object") return false;
  const data = value as { undo: unknown; redo: unknown };
  if (!Array.isArray(data.undo) || !Array.isArray(data.redo) || data.undo.length + data.redo.length > MAX_BATCHES) return false;
  let count = 0;
  for (const batch of [...data.undo, ...data.redo]) {
    if (!Array.isArray(batch) || !batch.length || !batch.every(validMove)) return false;
    count += batch.length;
    const from = new Set(batch.map((m: Move) => m.from)), to = new Set(batch.map((m: Move) => m.to));
    if (from.size !== batch.length || to.size !== batch.length || batch.some((m: Move) => from.has(m.to))) return false;
  }
  return count <= MAX_MOVES;
}

export class MoveHistory {
  undo = $state<Move[][]>([]);
  redo = $state<Move[][]>([]);
  busy = $state(false);
  error = $state("");
  private key = "";
  private snapshot: string | null = null;
  private generation = 0;
  constructor(private exists: (path: string) => Promise<boolean>, private move: (from: string, to: string) => Promise<void>, private identity: (path: string) => Promise<Identity | undefined>) {}

  selectVault(root: string) {
    const key = root ? `kandinsky.explorer.moves.v1:${root}` : "";
    if (key === this.key) return;
    this.generation++;
    this.key = key;
    this.undo = []; this.redo = []; this.error = ""; this.snapshot = null;
    if (!key) return;
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        const data: unknown = JSON.parse(raw);
        if (!validStacks(data)) throw Error("invalid history");
        this.undo = data.undo; this.redo = data.redo;
      }
      this.snapshot = raw;
    } catch { this.error = "File move history is unavailable or invalid; it will not be replayed."; }
  }
  private unchanged(): boolean {
    try { return !!this.key && !this.error && localStorage.getItem(this.key) === this.snapshot; }
    catch { return false; }
  }
  private persist(): void {
    // Keep the newest whole batches and a fixed upper bound on storage.
    while (this.undo.length + this.redo.length > MAX_BATCHES || [...this.undo, ...this.redo].reduce((n, b) => n + b.length, 0) > MAX_MOVES) {
      if (this.undo.length) this.undo = this.undo.slice(1); else this.redo = this.redo.slice(1);
    }
    try {
      const raw = JSON.stringify({ undo: this.undo, redo: this.redo });
      localStorage.setItem(this.key, raw);
      this.snapshot = raw;
    } catch { this.error = "File moves were made, but their history could not be saved in this browser."; }
  }
  async apply(moves: Move[]): Promise<MoveResult> {
    if (this.busy) return { completed: [], failed: ["Another move is in progress."] };
    if (!this.unchanged()) return { completed: [], failed: ["File move history changed or is unavailable. Reopen Explorer before trying again."] };
    this.busy = true;
    const generation = this.generation;
    try {
      const result = await this.perform(moves, false, generation);
      if (result.completed.length && generation === this.generation) {
        if (!this.unchanged()) this.error = "File move history changed during the operation; the new moves were not recorded.";
        else { this.undo = [...this.undo, result.completed]; this.redo = []; this.persist(); }
      }
      return result;
    } finally { this.busy = false; }
  }
  async travel(direction: "undo" | "redo"): Promise<MoveResult> {
    if (this.busy) return { completed: [], failed: ["Another move is in progress."] };
    if (!this.unchanged()) return { completed: [], failed: ["File move history changed or is unavailable. Reopen Explorer before trying again."] };
    const source = direction === "undo" ? this.undo : this.redo;
    const batch = source.at(-1);
    if (!batch) return { completed: [], failed: [] };
    this.busy = true;
    const generation = this.generation;
    try {
      const work = direction === "undo" ? [...batch].reverse().map(({ from, to, identity }) => ({ from: to, to: from, identity })) : batch;
      const result = await this.perform(work, true, generation);
      if (generation !== this.generation) return result;
      const done = direction === "undo" ? result.completed.map(({ from, to, identity }) => ({ from: to, to: from, identity })).reverse() : result.completed;
      const doneKeys = new Set(done.map((m) => m.from));
      const remaining = batch.filter((m) => !doneKeys.has(m.from));
      if (direction === "undo") { this.undo = [...source.slice(0, -1), ...(remaining.length ? [remaining] : [])]; if (done.length) this.redo = [...this.redo, done]; }
      else { this.redo = [...source.slice(0, -1), ...(remaining.length ? [remaining] : [])]; if (done.length) this.undo = [...this.undo, done]; }
      if (done.length) {
        if (!this.unchanged()) this.error = "File move history changed during the operation; the result was not recorded.";
        else this.persist();
      }
      return result;
    } finally { this.busy = false; }
  }
  private async perform(moves: Move[], verify: boolean, generation: number): Promise<MoveResult> {
    const completed: Move[] = [], failed: string[] = [];
    const occupied: string[] = [];
    const targets = new Set<string>(), sources = new Set<string>();
    if (!moves.length || moves.length > MAX_MOVES) return { completed, failed: ["Too many moves for one operation."] };
    for (const { from, to } of moves) {
      if (!validPath(from) || !validPath(to) || from === to || targets.has(to) || sources.has(from) || moves.some((m) => m.from === to || (m.from !== from && (from.startsWith(m.from + "/") || to.startsWith(m.from + "/")))))
        return { completed, failed: [`Invalid or duplicate destination: ${to}`] };
      targets.add(to); sources.add(from);
    }
    for (const m of moves) {
      try {
        if (generation !== this.generation || !this.unchanged()) throw Error("Vault or move history changed; stopped.");
        if (!(await this.exists(m.from))) throw Error("Source no longer exists");
        // On a case-insensitive volume a spelling change can name the same
        // file. Let the core compare file identities and reject a distinct one.
        if (m.from.toLowerCase() !== m.to.toLowerCase() && await this.exists(m.to)) {
          occupied.push(m.to);
          failed.push(`${m.from}: Destination already exists`);
          continue;
        }
        if (verify) {
          const actual = await this.identity(m.from);
          if (!m.identity || !actual || actual.kind !== m.identity.kind || actual.size !== m.identity.size || actual.modified !== m.identity.modified || actual.digest !== m.identity.digest)
            throw Error("Identity uncertain or file changed; skipped");
        }
        if (generation !== this.generation || !this.unchanged()) throw Error("Vault or move history changed; stopped.");
        await this.move(m.from, m.to);
        let identity: Identity | undefined;
        try { identity = await this.identity(m.to); } catch { /* The move succeeded even if inspection failed. */ }
        completed.push({ ...m, identity });
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && await this.exists(m.to).catch(() => false)) occupied.push(m.to);
        failed.push(`${m.from}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return { completed, failed, occupied };
  }
}
