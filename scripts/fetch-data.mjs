// =====================================================================
// fetch-data.mjs — génère un SNAPSHOT de la PokéAPI dans ./data
//
//   node scripts/fetch-data.mjs [--limit 1025] [--out data] [--base <url>] [--force]
//   (--base : autre serveur PokéAPI, ex. une instance auto-hébergée)
//
// Le site lit ce dossier en priorité : les joueurs ne font alors AUCUNE
// requête vers la PokéAPI (zéro risque de rate limit, chargement instantané).
// Le script utilise le même client poli que le navigateur (file d'attente,
// retry, pause globale sur 429) et la même normalisation, donc le même format.
//
// Fichiers produits : meta.json, pokemon/<id>.json
// Les fichiers déjà présents sont conservés (relance = reprise), sauf --force.
// =====================================================================

import { access, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG } from "../js/config.js";
import { createClient } from "../js/data/pokeapi.js";
import { normalizePokemon } from "../js/data/normalize.js";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const force = args.includes("--force");
const limit = Number(opt("limit", CONFIG.maxPokemonId));
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const out = resolve(root, opt("out", "data"));

const client = createClient({
  base: opt("base", "https://pokeapi.co/api/v2"),
  maxConcurrent: CONFIG.maxConcurrentRequests,
  minDelayMs: CONFIG.minDelayBetweenMs,
  maxRetries: 5,
});

const exists = (path) => access(path).then(() => true, () => false);

console.log(`Snapshot PokéAPI → ${out} (Pokémon 1 à ${limit})`);

const ids = Array.from({ length: limit }, (_, i) => i + 1);
let done = 0;
let skipped = 0;
const failed = [];

await Promise.all(
  ids.map(async (id) => {
    const file = join(out, "pokemon", `${id}.json`);
    try {
      if (!force && (await exists(file))) {
        skipped++;
      } else {
        const [raw, species] = await Promise.all([
          client.get(`/pokemon/${id}`),
          client.get(`/pokemon-species/${id}`).catch(() => null), // nom FR / couleur : « plus »
        ]);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, JSON.stringify(normalizePokemon(raw, species)));
      }
    } catch (e) {
      failed.push(id);
      console.warn(`\n  ! #${id} ignoré (${e.message})`);
    }
    process.stdout.write(`\r  ${++done}/${ids.length}   `);
  }),
);
process.stdout.write("\n");

const ok = ids.length - failed.length;
if (ok === 0) {
  console.error("Aucun Pokémon récupéré : pas de snapshot écrit.");
  process.exit(1);
}
await mkdir(out, { recursive: true });
await writeFile(
  join(out, "meta.json"),
  JSON.stringify({ generatedAt: new Date().toISOString(), limit, pokemon: ok }),
);
console.log(
  `OK : ${ok}/${ids.length} Pokémon (${skipped} déjà présents), ${client.stats.network} requêtes, ${client.stats.retries} réessais.`,
);
if (failed.length) console.warn(`Manquants (le site les chargera via l'API) : ${failed.join(", ")}`);
