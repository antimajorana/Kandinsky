// Device-only, per-vault recovery for unsaved thoughts and Daily Notes. Nothing is written
// into the journal, preferences, a syncable vault folder or the browser's localStorage.
export type Thought = { notes:string; title:string; next:string; expanded:boolean; fromPrompt?:boolean };
export type Daily = { text:string; mtime?:number; conflict?:boolean };
export type Draft = Thought | Daily;
export type Copy = { scope:string; owner:string; revision:string; time:number; body:Draft };

const id = () => crypto.getRandomValues(new Uint32Array(4)).join("-");
const windowId = id();
export const draftOwner = () => windowId + ":" + id();
const lockName = (window:string) => "kandinsky-drafts-" + window;

let opening: Promise<IDBDatabase> | undefined;
function database() {
  if (opening) return opening;
  // A live window's drafts belong to that window. The lock goes away even if the
  // renderer crashes. On older WebViews the revision check still protects new edits.
  if (navigator.locks) void navigator.locks.request(lockName(windowId), () =>
    new Promise<void>(done => window.addEventListener("pagehide", () => done(), { once:true }))
  ).catch(() => {});
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("kandinsky-private-drafts", 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore("copies", { keyPath:["scope", "owner"] });
      store.createIndex("scope", "scope");
    };
    req.onblocked = req.onerror = () => reject(new Error("Draft storage unavailable"));
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); opening = undefined; };
      db.onclose = () => { opening = undefined; };
      resolve(db);
    };
  });
  return opening;
}

async function transaction(mode: IDBTransactionMode, fn:(store:IDBObjectStore) => void) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("copies", mode);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(new Error("Draft could not be updated"));
    fn(tx.objectStore("copies"));
  });
}

function valid(copy:Copy, scope:string) {
  if (!copy || copy.scope !== scope || typeof copy.owner !== "string" ||
      typeof copy.revision !== "string" || !Number.isFinite(copy.time)) return false;
  const d = copy.body;
  if (!d || typeof d !== "object") return false;
  if ("text" in d) return scope.startsWith("calendar:") && typeof d.text === "string" &&
    (d.mtime === undefined || Number.isSafeInteger(d.mtime)) && (d.conflict === undefined || typeof d.conflict === "boolean");
  return scope.startsWith("daybook:") && [d.notes,d.title,d.next].every(t => typeof t === "string") &&
    typeof d.expanded === "boolean" && (d.fromPrompt === undefined || typeof d.fromPrompt === "boolean");
}

export async function recoverable(scope:string) {
  let records:Copy[] = [];
  await transaction("readonly", store => {
    const request = store.index("scope").getAll(scope);
    request.onsuccess = () => { records = request.result; };
  });
  const held = await navigator.locks?.query().then(r => r.held ?? [], () => []) ?? [];
  return records.filter(copy => {
    if (!valid(copy, scope)) return false;
    const window = copy.owner.split(":")[0];
    return window !== windowId && !held.some(lock => lock.name === lockName(window));
  }).sort((a,b) => b.time - a.time);
}

// A large daily note can change faster than the device commits a copy. Keep only
// the newest pending text and settle callers after that transaction completes.
const pending = new Map<string, {body?:Draft; changed:boolean; done:Promise<void>}>();
export function storeDraft(scope:string, owner:string, body?:Draft) {
  const key = JSON.stringify([scope, owner]);
  const active = pending.get(key);
  if (active) {
    active.body = body;
    active.changed = true;
    return active.done;
  }
  const row = {body, changed:true, done:Promise.resolve()};
  pending.set(key,row);
  row.done = (async () => {
    try {
      do {
        row.changed = false;
        const latest = row.body;
        try {
          await transaction("readwrite", store => {
            if (latest) store.put({scope, owner, body:latest, time:Date.now(), revision:id()});
            else store.delete([scope,owner]);
          });
        } catch (e) { if (!row.changed) throw e; }
      } while (row.changed);
    } finally { pending.delete(key); }
  })();
  return row.done;
}

// Transfer a resumed draft in the same transaction that checks the copy. Never
// delete a newer revision or accept the same copy twice in two windows.
export function resolveDraft(copy:Copy, owner:string, resume?:() => boolean) {
  return transaction("readwrite", store => {
    const key = [copy.scope, copy.owner];
    const request = store.get(key);
    request.onsuccess = () => {
      if (request.result?.revision !== copy.revision || (resume && !resume())) {
        store.transaction.abort();
        return;
      }
      if (resume) store.put({...copy,owner,time:Date.now(),revision:id()});
      store.delete(key);
    };
  });
}
