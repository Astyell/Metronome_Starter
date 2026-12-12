// =====================================================================
// normalize.js — transforme les réponses brutes de la PokéAPI en un objet
// « slim » avec uniquement ce dont le jeu a besoin. Fonctions pures :
// partagées entre le navigateur et le script de snapshot.
// C'est AUSSI le format stocké dans le cache et dans /data.
//
// On fusionne /pokemon/<id> (types, poids, talents, attaques, cri, images)
// et /pokemon-species/<id> (nom FR/EN, couleur, groupes œuf, forme), plus
// les noms français des talents et attaques (appels séparés, voir
// fetch-pokemon.js).
// =====================================================================

import { artworkUrl, cryUrl, spriteUrl } from "../util.js";

// Groupes de versions du plus ancien au plus récent : sert à choisir la
// liste d'attaques « actuelle » d'un Pokémon.
export const VERSION_GROUP_ORDER = [
  "red-blue", "yellow", "gold-silver", "crystal", "ruby-sapphire", "emerald",
  "firered-leafgreen", "diamond-pearl", "platinum", "heartgold-soulsilver",
  "black-white", "colosseum", "xd", "black-2-white-2", "x-y",
  "omega-ruby-alpha-sapphire", "sun-moon", "ultra-sun-ultra-moon",
  "lets-go-pikachu-lets-go-eevee", "sword-shield", "the-isle-of-armor",
  "the-crown-tundra", "brilliant-diamond-and-shining-pearl", "legends-arceus",
  "scarlet-violet", "the-teal-mask", "the-indigo-disk",
];

const frName = (resource) => resource?.names?.find((n) => n.language.name === "fr")?.name ?? null;
const enName = (resource) => resource?.names?.find((n) => n.language.name === "en")?.name ?? null;
export { frName };

/**
 * Première et dernière attaque apprises PAR NIVEAU, dans la liste d'attaques
 * du jeu le plus récent où le Pokémon en apprend. Les attaques de niveau 0
 * (apprises à l'évolution) sont ignorées. Égalité : la première rencontrée.
 */
export function learnsetEnds(raw) {
  const byGroup = new Map();
  for (const m of raw.moves ?? []) {
    for (const d of m.version_group_details ?? []) {
      if (d.move_learn_method?.name !== "level-up" || !(d.level_learned_at >= 1)) continue;
      const group = d.version_group.name;
      if (!byGroup.has(group)) byGroup.set(group, []);
      byGroup.get(group).push({ name: m.move.name, level: d.level_learned_at });
    }
  }
  let best = null;
  let bestRank = -2;
  for (const [group, list] of byGroup) {
    const rank = VERSION_GROUP_ORDER.indexOf(group);
    if (rank > bestRank) { best = list; bestRank = rank; }
  }
  if (!best?.length) return { first: null, last: null };
  let first = best[0];
  let last = best[0];
  for (const m of best) {
    if (m.level < first.level) first = m;
    if (m.level > last.level) last = m;
  }
  return { first, last };
}

/**
 * @param names  { moves: { slug: nomFR }, abilities: { slug: nomFR } } (facultatif)
 */
export function normalizePokemon(raw, species = null, names = {}) {
  const stats = Object.fromEntries(raw.stats.map((s) => [s.stat.name, s.base_stat]));
  const { first, last } = learnsetEnds(raw);
  const move = (m) => m && { name: m.name, frName: names.moves?.[m.name] ?? null, level: m.level };

  return {
    id: raw.id,
    name: raw.name,
    enName: enName(species),          // nom d'espèce anglais (ex. « Mr. Mime ») : sert à l'export Showdown
    frName: frName(species),
    types: [...raw.types].sort((a, b) => a.slot - b.slot).map((t) => t.type.name),
    weight: raw.weight / 10,          // hectogrammes → kg
    height: raw.height / 10,          // décimètres → m
    bst: Object.values(stats).reduce((a, b) => a + b, 0),
    color: species?.color?.name ?? null,
    eggGroups: (species?.egg_groups ?? []).map((g) => g.name),
    shape: species?.shape?.name ?? null,
    abilities: [...(raw.abilities ?? [])]
      .sort((a, b) => a.slot - b.slot)
      .map((a) => ({
        name: a.ability.name,
        frName: names.abilities?.[a.ability.name] ?? null,
        hidden: !!a.is_hidden,
      })),
    firstMove: move(first),
    lastMove: move(last),
    cry: raw.cries?.latest ?? cryUrl(raw.id),
    art: raw.sprites?.other?.["official-artwork"]?.front_default ?? artworkUrl(raw.id),
    icon: raw.sprites?.front_default ?? spriteUrl(raw.id),
  };
}
