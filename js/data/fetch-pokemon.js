// =====================================================================
// fetch-pokemon.js — assemble UNE fiche Pokémon à partir de l'API :
//   /pokemon/<id> + /pokemon-species/<id> + noms FR des talents et des
//   deux attaques retenues (/ability/<nom>, /move/<nom>).
// Utilisé par le repository (navigateur) et par le script de snapshot.
// Les noms français sont un « plus » : un échec n'empêche jamais la fiche.
// =====================================================================

import { frName, learnsetEnds, normalizePokemon } from "./normalize.js";

/** Résolveur de noms FR avec mémoire : getName("move", "tackle") → "Charge" | null. */
export function createNameResolver(client) {
  const memo = new Map();
  return (kind, slug) => {
    const key = `${kind}:${slug}`;
    if (!memo.has(key)) memo.set(key, client.get(`/${kind}/${slug}`).then(frName, () => null));
    return memo.get(key);
  };
}

export async function fetchPokemon(client, id, getName = createNameResolver(client)) {
  const [raw, species] = await Promise.all([
    client.get(`/pokemon/${id}`),
    client.get(`/pokemon-species/${id}`).catch(() => null),
  ]);

  const { first, last } = learnsetEnds(raw);
  const moveSlugs = [...new Set([first?.name, last?.name].filter(Boolean))];
  const abilitySlugs = [...new Set((raw.abilities ?? []).map((a) => a.ability.name))];

  const resolveAll = async (kind, slugs) =>
    Object.fromEntries(await Promise.all(slugs.map(async (s) => [s, await getName(kind, s).catch(() => null)])));
  const [moves, abilities] = await Promise.all([
    resolveAll("move", moveSlugs),
    resolveAll("ability", abilitySlugs),
  ]);

  return normalizePokemon(raw, species, { moves, abilities });
}
