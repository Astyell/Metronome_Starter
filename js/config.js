// =====================================================================
// config.js — tous les réglages au même endroit
// =====================================================================

// `env.js` (chargé avant les modules) peut surcharger certaines valeurs
// sans toucher au code (utile pour Docker ou un serveur de signalisation perso).
const ENV = (typeof window !== "undefined" && window.__ENV) || {};

export const CONFIG = {
  // --- PokéAPI ------------------------------------------------------
  apiBase: ENV.apiBase ?? "https://pokeapi.co/api/v2",

  // Snapshot optionnel généré par `node scripts/fetch-data.mjs` : les
  // visiteurs ne contactent alors jamais la PokéAPI. `null` pour désactiver.
  snapshotBase: ENV.snapshotBase === undefined ? "./data" : ENV.snapshotBase,

  // --- Cache navigateur (IndexedDB) ----------------------------------
  cacheName: "metronome-starter-cache",
  cacheVersion: 2,                       // incrémente pour invalider tout le cache (format des fiches v2)
  cacheTtlMs: 30 * 24 * 60 * 60 * 1000,  // 30 jours

  // --- Politesse envers l'API ---------------------------------------
  maxConcurrentRequests: 4,
  minDelayBetweenMs: 60,
  maxRetries: 3,

  // --- Jeu ----------------------------------------------------------
  maxPokemonId: 1025,   // dernier Pokémon proposé (génération IX incluse)

  // --- Réseau -------------------------------------------------------
  // "peer" = WebRTC via PeerJS (en ligne, fonctionne sur GitHub Pages)
  // "broadcast" = onglets du même navigateur (tests, partie à deux sur un écran)
  transport: ENV.transport ?? "peer",
  // Script PeerJS (version figée). Pour ne pas dépendre d'un CDN, copie
  // peerjs.min.js dans ./vendor/ et mets "./vendor/peerjs.min.js".
  peerScriptUrl: ENV.peerScriptUrl ?? "https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js",
  // Options passées à `new Peer()` : serveur de signalisation perso, serveurs ICE…
  // Ex. { host: "localhost", port: 9000, path: "/", secure: false }
  peerOptions: ENV.peerOptions ?? {},
};
