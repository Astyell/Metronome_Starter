// =====================================================================
// clues.js — les RÈGLES D'INDICES (ce que voit le joueur qui choisit).
//
// Pour AJOUTER une règle :
//   1. écris un objet { id, name, description, items(pokemon) } ci-dessous
//   2. ajoute-le à CLUE_RULES en bas du fichier
//   C'est tout : le salon, la partie et le mensonge la gèrent seuls.
//
// `items(pokemon)` renvoie la liste des DONNÉES de l'indice, par exemple
// les types donnent 1 ou 2 données. Chaque donnée est :
//   { key, label, kind: "number" | "choice", value, … }
//   - number : min, integer?, unit?, prefix?, pad?
//   - choice : choices: [{ value, label }]
// Renvoyer [] = indice indisponible pour ce Pokémon (la règle est alors
// ignorée pour le tour).
// Le mensonge modifie UNE de ces données : il fonctionne donc sur toutes
// les règles sans code supplémentaire.
// =====================================================================

export const TYPE_LABELS = {
  normal: "Normal", fire: "Feu", water: "Eau", electric: "Électrik", grass: "Plante",
  ice: "Glace", fighting: "Combat", poison: "Poison", ground: "Sol", flying: "Vol",
  psychic: "Psy", bug: "Insecte", rock: "Roche", ghost: "Spectre", dragon: "Dragon",
  dark: "Ténèbres", steel: "Acier", fairy: "Fée",
};

export const COLOR_LABELS = {
  black: "Noir", blue: "Bleu", brown: "Marron", gray: "Gris", green: "Vert",
  pink: "Rose", purple: "Violet", red: "Rouge", white: "Blanc", yellow: "Jaune",
};

export const GENERATIONS = [
  { n: 1, label: "I", from: 1, to: 151 },
  { n: 2, label: "II", from: 152, to: 251 },
  { n: 3, label: "III", from: 252, to: 386 },
  { n: 4, label: "IV", from: 387, to: 493 },
  { n: 5, label: "V", from: 494, to: 649 },
  { n: 6, label: "VI", from: 650, to: 721 },
  { n: 7, label: "VII", from: 722, to: 809 },
  { n: 8, label: "VIII", from: 810, to: 905 },
  { n: 9, label: "IX", from: 906, to: 1025 },
];
export const genOf = (id) => GENERATIONS.find((g) => id >= g.from && id <= g.to)?.n ?? null;

const choicesOf = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const TYPE_CHOICES = choicesOf(TYPE_LABELS);
const COLOR_CHOICES = choicesOf(COLOR_LABELS);
const GEN_CHOICES = GENERATIONS.map((g) => ({ value: String(g.n), label: `Génération ${g.label}` }));

// ---------------------------------------------------------------------
// Les règles
// ---------------------------------------------------------------------
const dex = {
  id: "dex",
  name: "Numéro de Pokédex",
  description: "Le numéro national du Pokémon.",
  items: (p) => [
    { key: "dex", label: "N° Pokédex", kind: "number", value: p.id, min: 1, integer: true, prefix: "#", pad: 3 },
  ],
};

const types = {
  id: "types",
  name: "Types",
  description: "Un ou deux types (le nombre de types est déjà un indice).",
  items: (p) =>
    p.types.map((t, i) => ({
      key: `type${i}`,
      label: p.types.length > 1 ? `Type ${i + 1}` : "Type",
      kind: "choice",
      value: t,
      choices: TYPE_CHOICES,
    })),
};

const weight = {
  id: "weight",
  name: "Poids",
  description: "Le poids en kilogrammes.",
  items: (p) => [{ key: "weight", label: "Poids", kind: "number", value: p.weight, min: 0.1, unit: "kg" }],
};

const height = {
  id: "height",
  name: "Taille",
  description: "La taille en mètres.",
  items: (p) => [{ key: "height", label: "Taille", kind: "number", value: p.height, min: 0.1, unit: "m" }],
};

const bst = {
  id: "bst",
  name: "Total des stats de base",
  description: "La somme des 6 statistiques de base (PV, Attaque, Défense…).",
  items: (p) => [{ key: "bst", label: "Total stats", kind: "number", value: p.bst, min: 1, integer: true }],
};

const color = {
  id: "color",
  name: "Couleur",
  description: "La couleur Pokédex de l'espèce.",
  items: (p) =>
    p.color ? [{ key: "color", label: "Couleur", kind: "choice", value: p.color, choices: COLOR_CHOICES }] : [],
};

const generation = {
  id: "generation",
  name: "Génération",
  description: "La génération d'origine du Pokémon.",
  items: (p) => {
    const g = genOf(p.id);
    return g ? [{ key: "generation", label: "Génération", kind: "choice", value: String(g), choices: GEN_CHOICES }] : [];
  },
};

// L'ordre de ce tableau = l'ordre d'affichage dans le salon.
export const CLUE_RULES = [dex, types, weight, height, bst, color, generation];
export const RULE_MAP = Object.fromEntries(CLUE_RULES.map((r) => [r.id, r]));

// ---------------------------------------------------------------------
// Outils génériques (aucune règle n'a besoin d'y toucher)
// ---------------------------------------------------------------------

/** Données d'indice d'un Pokémon pour une liste de règles. */
export function buildClue(ruleIds, pokemon) {
  return ruleIds.flatMap((id) => RULE_MAP[id].items(pokemon).map((item) => ({ ...item, rule: id })));
}

/** Texte affiché pour une donnée. */
export function formatItem(item) {
  if (item.kind === "choice") {
    return item.choices.find((c) => c.value === item.value)?.label ?? String(item.value);
  }
  let v = String(item.value);
  if (item.pad) v = v.padStart(item.pad, "0");
  v = v.replace(".", ",");
  return `${item.prefix ?? ""}${v}${item.unit ? ` ${item.unit}` : ""}`;
}

/** Valide la valeur d'un mensonge. Renvoie la valeur normalisée ou lève une Error. */
export function validateValue(item, raw) {
  if (item.kind === "choice") {
    const v = String(raw);
    if (!item.choices.some((c) => c.value === v)) throw new Error("Valeur non autorisée.");
    return v;
  }
  const n = Number(String(raw).replace(",", "."));
  if (!Number.isFinite(n)) throw new Error("Nombre invalide.");
  if (item.min != null && n < item.min) throw new Error(`Minimum : ${item.min}.`);
  if (item.integer && !Number.isInteger(n)) throw new Error("Un nombre entier est attendu.");
  return item.integer ? n : Math.round(n * 10) / 10;
}
