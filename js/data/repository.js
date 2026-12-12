// =====================================================================
// repository.js — LA porte d'entrée des données pour le reste du code.
// Ordre de recherche pour chaque Pokémon :
//   1. cache (mémoire + IndexedDB)
//   2. snapshot statique ./data (généré par scripts/fetch-data.mjs)
//   3. PokéAPI (via le client poli) puis mise en cache
// Le jeu ne parle jamais directement à l'API.
// =====================================================================

import { fetchPokemon } from "./fetch-pokemon.js";
import { frName } from "./normalize.js";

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
      const snap = snapshotFile ? await fromSnapshot(snapshotFile) : null;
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

  // Nom français d'un talent ou d'une attaque, mis en cache (ex. "Charge").
  // Ne rejette jamais : null si inconnu.
  const getName = (kind, slug) =>
    resolve(`name:${kind}:${slug}`, null, async () => frName(await client.get(`/${kind}/${slug}`))).catch(
      () => null,
    );

  /** Fiche complète d'un Pokémon (pokémon + espèce + noms FR des talents/attaques). */
  const getPokemon = (id) =>
    resolve(`pokemon:${id}`, `pokemon/${id}.json`, () => fetchPokemon(client, id, getName));

  return { stats, getPokemon };
}
