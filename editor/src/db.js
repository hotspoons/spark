// Browser storage for the editor: media blobs and projects live in IndexedDB. Where IndexedDB is
// unavailable (private modes, sandboxed frames) everything falls back to memory for the session, and
// the editor tells the user to save a project file instead.

// media: id -> { meta, blob }; projects: id -> project; meta: small settings (open tabs, last project);
// library: id -> media meta of the shared library (the blobs live in "media", shared by everything)
const DB = "spark-editor", VERSION = 2, STORES = ["media", "projects", "meta", "library"];
const memory = Object.fromEntries(STORES.map((s) => [s, new Map()]));
let dbp = null;
export let persistent = false;

function open() {
  return (dbp ||= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, VERSION);
      req.onupgradeneeded = () => STORES.forEach((s) => req.result.objectStoreNames.contains(s) || req.result.createObjectStore(s));
      req.onsuccess = () => resolve(req.result);
      req.onerror = req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }).then((db) => ((persistent = !!db), db)));
}

// Runs one request against a store and resolves with its result.
async function run(store, mode, request, fallback) {
  const db = await open();
  if (!db) return fallback(memory[store]);
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode), req = request(t.objectStore(store));
    t.oncomplete = () => resolve(req.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

export const get = (store, key) => run(store, "readonly", (s) => s.get(key), (m) => m.get(key));
export const put = (store, key, value) => run(store, "readwrite", (s) => s.put(value, key), (m) => void m.set(key, value));
export const del = (store, key) => run(store, "readwrite", (s) => s.delete(key), (m) => void m.delete(key));
export const keys = (store) => run(store, "readonly", (s) => s.getAllKeys(), (m) => [...m.keys()]);
export const ready = () => open().then(() => persistent);
