// Petits utilitaires partagés (navigateur + Node).

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Générateur pseudo-aléatoire déterministe (pour les tests). */
export function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = (arr, rng = Math.random) => arr[Math.floor(rng() * arr.length)];

export function shuffle(arr, rng = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** "mr-mime" -> "Mr Mime" */
export const prettyName = (name) =>
  String(name)
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");

/** Code de salle lisible (sans 0/O, 1/I/L). */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function randomCode(length = 5, rng = Math.random) {
  let out = "";
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[Math.floor(rng() * CODE_ALPHABET.length)];
  return out;
}
export const normalizeCode = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const SPRITES = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon";
export const spriteUrl = (id) => `${SPRITES}/${id}.png`;
export const artworkUrl = (id) => `${SPRITES}/other/official-artwork/${id}.png`;
// Cris au format .ogg, hébergés par le projet PokéAPI.
export const cryUrl = (id) =>
  `https://raw.githubusercontent.com/PokeAPI/cries/main/cries/pokemon/latest/${id}.ogg`;
