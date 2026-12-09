// =====================================================================
// cache.js — cache clé/valeur avec expiration (TTL)
//   1) mémoire (instantané)
//   2) IndexedDB (persiste entre les visites)
// Si IndexedDB est indisponible (navigation privée, Node, tests…), on
// reste simplement sur la mémoire : rien ne casse.
// =====================================================================

const STORE = "kv";

export function createCache({ name, version = 1, ttlMs }) {
  const mem = new Map();
  const stats = { hits: 0, misses: 0 };
  let dbPromise = null;

  const fresh = (entry) => entry && Date.now() - entry.t < ttlMs;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (typeof indexedDB === "undefined") return resolve(null);
      try {
        // La version fait partie du nom : l'incrémenter repart d'un cache vide.
        const req = indexedDB.open(`${name}-v${version}`, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function run(mode, fn) {
    const db = await openDb();
    if (!db) return undefined;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req?.result);
        tx.onerror = tx.onabort = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
  }

  return {
    stats,

    /** Renvoie la valeur, ou `undefined` si absente / expirée. */
    async get(key) {
      let entry = mem.get(key);
      if (!fresh(entry)) {
        entry = await run("readonly", (s) => s.get(key));
        if (fresh(entry)) mem.set(key, entry);
      }
      if (fresh(entry)) {
        stats.hits++;
        return entry.v;
      }
      stats.misses++;
      return undefined;
    },

    async set(key, value) {
      const entry = { v: value, t: Date.now() };
      mem.set(key, entry);
      await run("readwrite", (s) => s.put(entry, key));
    },

    async clear() {
      mem.clear();
      await run("readwrite", (s) => s.clear());
    },
  };
}
