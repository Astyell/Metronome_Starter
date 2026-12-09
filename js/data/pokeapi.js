// =====================================================================
// pokeapi.js — client HTTP « poli » pour la PokéAPI
//   - file d'attente : N requêtes simultanées max
//   - délai minimum entre deux départs de requêtes
//   - dédoublonnage : deux demandes du même chemin = une seule requête
//   - retry avec backoff sur 429 / 5xx / erreurs réseau (respecte Retry-After)
//   - un 429 met TOUTES les requêtes en pause (pas seulement celle-là)
// Aucune dépendance au navigateur : utilisable aussi depuis Node.
// =====================================================================

import { sleep } from "../util.js";

export class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} pour ${url}`);
    this.name = "HttpError";
    this.status = status;
  }
}

export function createClient({
  base,
  maxConcurrent = 4,
  minDelayMs = 60,
  maxRetries = 3,
  fetchImpl = (...args) => fetch(...args),
  sleepImpl = sleep,
} = {}) {
  const inflight = new Map();
  const queue = [];
  const stats = { network: 0, retries: 0, deduped: 0 };
  let active = 0;
  let nextSlot = 0;
  let pausedUntil = 0;

  const backoff = (attempt) => 500 * 2 ** attempt + Math.random() * 200;

  // Réserve un créneau de départ (de façon synchrone), puis attend si besoin.
  async function gate() {
    const now = Date.now();
    const start = Math.max(now, nextSlot, pausedUntil);
    nextSlot = start + minDelayMs;
    if (start > now) await sleepImpl(start - now);
  }

  async function execute(path) {
    const url = base + path;
    for (let attempt = 0; ; attempt++) {
      await gate();
      stats.network++;

      let res;
      try {
        res = await fetchImpl(url);
      } catch (err) {
        if (attempt >= maxRetries) throw err;
        stats.retries++;
        await sleepImpl(backoff(attempt));
        continue;
      }

      if (res.ok) return res.json();

      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= maxRetries) throw new HttpError(res.status, url);

      const retryAfter = Number(res.headers?.get?.("retry-after"));
      const wait = retryAfter > 0 ? retryAfter * 1000 : backoff(attempt);
      stats.retries++;
      if (res.status === 429) pausedUntil = Date.now() + wait; // pause globale
      else await sleepImpl(wait);
    }
  }

  function pump() {
    while (active < maxConcurrent && queue.length) {
      const job = queue.shift();
      active++;
      execute(job.path)
        .then(job.resolve, job.reject)
        .finally(() => {
          active--;
          pump();
        });
    }
  }

  return {
    stats,
    /** GET <base><path> → JSON. Ex : get("/pokemon/25") */
    get(path) {
      if (inflight.has(path)) {
        stats.deduped++;
        return inflight.get(path);
      }
      const promise = new Promise((resolve, reject) => {
        queue.push({ path, resolve, reject });
        pump();
      }).finally(() => inflight.delete(path));
      inflight.set(path, promise);
      return promise;
    },
  };
}
