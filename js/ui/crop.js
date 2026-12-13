// =====================================================================
// crop.js — extrait de sprite (navigateur uniquement, via <canvas>).
//
// Charge l'illustration officielle, choisit une fenêtre de 28 à 40 % de
// l'image qui contient assez de pixels opaques (pour ne pas montrer du vide),
// et renvoie un petit JPEG en data-URL (~5 Ko : léger pour le réseau P2P).
// Appelé UNIQUEMENT par l'hôte (hook `prepare` de HostRoom) ; le joueur qui
// choisit reçoit l'image, jamais l'URL de l'illustration.
// =====================================================================

const OUT = 128;      // taille de l'extrait envoyé (px)
const PROBE = 96;     // résolution de l'analyse de transparence
const ATTEMPTS = 60;
const MIN_COVER = 0.6;
// Part de la largeur de l'illustration montrée : plus c'est petit, plus c'est zoomé.
const ZOOM_MIN = 0.12, ZOOM_MAX = 0.2;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous"; // sinon le canvas serait « tainted » et illisible
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image illisible"));
    img.src = url;
  });
}

/** @returns {Promise<string|null>} data-URL JPEG, ou null si impossible. */
export async function makeCrop(url, rng = Math.random) {
  try {
    const img = await loadImage(url);
    const w = img.naturalWidth, h = img.naturalHeight;
    if (w < 16 || h < 16) return null;

    const probe = document.createElement("canvas");
    probe.width = probe.height = PROBE;
    const pctx = probe.getContext("2d", { willReadFrequently: true });
    pctx.drawImage(img, 0, 0, PROBE, PROBE);
    const alpha = pctx.getImageData(0, 0, PROBE, PROBE).data;
    const coverage = (x, y, s) => {
      let on = 0, total = 0;
      for (let j = y; j < y + s; j++) for (let i = x; i < x + s; i++) { total++; if (alpha[(j * PROBE + i) * 4 + 3] > 40) on++; }
      return on / total;
    };

    let best = null;
    for (let k = 0; k < ATTEMPTS; k++) {
      const s = Math.round(PROBE * (ZOOM_MIN + rng() * (ZOOM_MAX - ZOOM_MIN)));
      const x = Math.floor(rng() * (PROBE - s + 1));
      const y = Math.floor(rng() * (PROBE - s + 1));
      const c = coverage(x, y, s);
      if (!best || c > best.c) best = { x, y, s, c };
      if (c >= MIN_COVER) break;
    }

    const out = document.createElement("canvas");
    out.width = out.height = OUT;
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#1b2030";
    ctx.fillRect(0, 0, OUT, OUT);
    ctx.imageSmoothingQuality = "high";
    const k = w / PROBE, kh = h / PROBE;
    ctx.drawImage(img, best.x * k, best.y * kh, best.s * k, best.s * kh, 0, 0, OUT, OUT);
    return out.toDataURL("image/jpeg", 0.75);
  } catch {
    return null;
  }
}

/** Hook `prepare` pour HostRoom : { crop } pour un Pokémon. */
export async function prepareExtras(pokemon, rng) {
  const crop = await makeCrop(pokemon.art, rng);
  return crop ? { crop } : {};
}
