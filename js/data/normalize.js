// =====================================================================
// normalize.js — transforme les réponses brutes de la PokéAPI en un objet
// « slim » avec uniquement ce dont le jeu a besoin. Fonction pure :
// partagée entre le navigateur et le script de snapshot.
// C'est AUSSI le format stocké dans le cache et dans /data.
//
// On fusionne /pokemon/<id> (types, poids, taille, stats, images) et
// /pokemon-species/<id> (nom français, couleur…).
// =====================================================================

import { artworkUrl, spriteUrl } from "../util.js";

export function normalizePokemon(raw, species = null) {
  const stats = Object.fromEntries(raw.stats.map((s) => [s.stat.name, s.base_stat]));
  return {
    id: raw.id,
    name: raw.name,
    frName: species?.names?.find((n) => n.language.name === "fr")?.name ?? null,
    types: [...raw.types].sort((a, b) => a.slot - b.slot).map((t) => t.type.name),
    weight: raw.weight / 10, // hectogrammes → kg
    height: raw.height / 10, // décimètres → m
    bst: Object.values(stats).reduce((a, b) => a + b, 0),
    color: species?.color?.name ?? null,
    art: raw.sprites?.other?.["official-artwork"]?.front_default ?? artworkUrl(raw.id),
    icon: raw.sprites?.front_default ?? spriteUrl(raw.id),
  };
}
