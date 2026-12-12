// =====================================================================
// repository.js — LA porte d'entrée des données pour le reste du code.
// Ordre de recherche pour chaque Pokémon :
//   1. cache (mémoire + IndexedDB)
//   2. snapshot statique ./data (généré par scripts/fetch-data.mjs)
//   3. PokéAPI (via le client poli) puis mise en cache
// Le jeu ne parle jamais directement à l'API.
// =====================================================================

import { normalizePokemon } from "./normalize.js";

export function createRepository({
  client,
  cache,
  snapshotBase = null,
  fetchImpl = (...args) => fetch(...args),
}) {
  const stats = { cacheHits: 0, snapshotHits: 0 };
  const pending = new Map();

  // --- snapshot ----------------------------------------------------
  let snapshotReady = null;
  function snapshotAvailable() {
    snapshotReady ??= (async () => {
      if (!snapshotBase) return false;
      try {
        return (await fetchImpl(`${snapshotBase}/meta.json`)).ok;
      } catch {
        return false;
      }
    })();
    return snapshotReady;
  }

  async function fromSnapshot(file) {
    if (!(await snapshotAvailable())) return null;
    try {
      const res = await fetchImpl(`${snapshotBase}/${file}`);
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }

  // --- cache → snapshot → API --------------------------------------
  function resolve(key, snapshotFile, loadFromApi) {
    if (pending.has(key)) return pending.get(key);
    const promise = (async () => {
      const cached = await cache.get(key);
      if (cached !== undefined) {
        stats.cacheHits++;
        return cached;
      }
      const snap = await fromSnapshot(snapshotFile);
      if (snap) {
        stats.snapshotHits++;
        return snap; // déjà local : inutile de le dupliquer dans le cache
      }
      const value = await loadFromApi();
      await cache.set(key, value);
      return value;
    })().finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
  }

  // --- API publique -------------------------------------------------

  /** Fiche complète d'un Pokémon (fusion /pokemon + /pokemon-species). */
  const getPokemon = (id) =>
    resolve(`pokemon:${id}`, `pokemon/${id}.json`, async () => {
      const [raw, species] = await Promise.all([
        client.get(`/pokemon/${id}`),
        // Les noms FR/couleur sont un « plus » : on tolère l'échec de cet appel.
        client.get(`/pokemon-species/${id}`).catch(() => null),
      ]);
      return normalizePokemon(raw, species);
    });

  return { stats, getPokemon };
}
