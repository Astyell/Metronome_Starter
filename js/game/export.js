// =====================================================================
// export.js — export d'équipe au format Pokémon Showdown, volontairement
// très basique : une espèce par bloc, sans attaques ni objets (le combat se
// règle ailleurs). Fonction pure.
//
//   Pikachu
//
//   Charizard
// =====================================================================

import { prettyName } from "../util.js";

/** Nom d'espèce attendu par Showdown (anglais), avec repli sur le nom de l'API. */
export const showdownName = (p) => p.enName || prettyName(p.name);

/** Une équipe → texte importable dans Showdown. */
export function showdownTeam(team) {
  return team.map((p) => showdownName(p)).join("\n\n");
}

/** Les deux équipes, séparées par un en-tête à la manière de Showdown. */
export function showdownBoth(players) {
  return players
    .filter(Boolean)
    .map((pl) => `=== ${pl.name} ===\n\n${showdownTeam(pl.team)}`)
    .join("\n\n");
}
