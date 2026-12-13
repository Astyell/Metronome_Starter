// =====================================================================
// app.js — interface. Ne fait qu'afficher la « vue » reçue (game.view) et
// envoyer des actions ; toute la logique est dans js/game, le réseau dans
// js/net, les données dans js/data.
// =====================================================================

import { CONFIG } from "./config.js";
import { createCache } from "./data/cache.js";
import { createClient } from "./data/pokeapi.js";
import { createRepository } from "./data/repository.js";
import { CLUE_RULES, GENERATIONS, RULE_MAP, formatItem } from "./game/clues.js";
import { GuestSession, HostRoom } from "./net/room.js";
import { TRANSPORTS, getTransport } from "./net/index.js";
import { esc, normalizeCode, prettyName } from "./util.js";
import { showdownBoth, showdownTeam } from "./game/export.js";
import { prepareExtras } from "./ui/crop.js";

// ---------- couche données ----------
const cache = createCache({ name: CONFIG.cacheName, version: CONFIG.cacheVersion, ttlMs: CONFIG.cacheTtlMs });
const client = createClient({
  base: CONFIG.apiBase,
  maxConcurrent: CONFIG.maxConcurrentRequests,
  minDelayMs: CONFIG.minDelayBetweenMs,
  maxRetries: CONFIG.maxRetries,
});
const repo = createRepository({ client, cache, snapshotBase: CONFIG.snapshotBase });

// ---------- état de l'interface ----------
const app = document.getElementById("app");
const params = new URLSearchParams(location.search);
const NAME_KEY = "metronome-starter:name";

function loadName() {
  try { return localStorage.getItem(NAME_KEY) || ""; } catch { return ""; }
}
function saveName(name) {
  try { localStorage.setItem(NAME_KEY, name); } catch { /* stockage indisponible */ }
}

const ui = {
  screen: "home",       // home | room
  client: null,         // HostRoom ou GuestSession
  code: null,
  view: null,           // dernière vue reçue
  editing: null,        // { opt, key } : donnée en cours de modification (mensonge)
  busy: false,
  lost: null,           // "closed" si la connexion à l'hôte est perdue
  form: {
    name: loadName(),
    code: normalizeCode(params.get("room")),
    transport: TRANSPORTS[params.get("transport")] ? params.get("transport") : CONFIG.transport,
  },
};

// ---------- petits helpers ----------
const displayName = (p) => p.frName || prettyName(p.name);
const dexNumber = (p) => `#${String(p.id).padStart(3, "0")}`;
const playerName = (v, i) => v.players[i]?.name ?? "…";
const LETTERS = "ABCDEF";

let toastTimer;
function toast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4500);
}

async function copy(text, okMessage) {
  try {
    await navigator.clipboard.writeText(text);
    toast(okMessage);
  } catch {
    toast("Copie impossible : sélectionne le texte à la main.");
  }
}

function updateStats() {
  document.getElementById("stats").textContent =
    `Réseau : ${client.stats.network} · Cache : ${repo.stats.cacheHits} · Snapshot : ${repo.stats.snapshotHits}`;
}

// =====================================================================
// Affichage
// =====================================================================
function render() {
  if (ui.screen === "home") app.innerHTML = homeHtml();
  else if (!ui.view) app.innerHTML = `<p class="loading">Connexion à la salle…</p>`;
  else app.innerHTML = roomHtml(ui.view);
  updateStats();
}

// ---------- accueil ----------
function homeHtml() {
  const radios = Object.values(TRANSPORTS)
    .map(
      (t) => `<label><input type="radio" name="transport" value="${t.id}" ${ui.form.transport === t.id ? "checked" : ""}> ${esc(t.label)}</label>`,
    )
    .join("");
  return `
    <section class="hero">
      <div class="metronome" aria-hidden="true"></div>
      <h1>Pokémon <span>Métronome</span></h1>
      <p class="lead">Le starter à l'aveugle, à deux : l'un voit les vrais starters, l'autre ne reçoit que des indices… et peut-être des mensonges.</p>
    </section>

    <section class="card">
      <label class="field"><span>Ton pseudo</span>
        <input id="f-name" maxlength="24" autocomplete="nickname" placeholder="Dresseur" value="${esc(ui.form.name)}">
      </label>
      <div class="split">
        <div class="col">
          <h2>Créer une salle</h2>
          <p class="hint">Tu deviens maître de salle : tu choisis les règles et tu lances la partie.</p>
          <button class="btn primary" data-act="create" ${ui.busy ? "disabled" : ""}>Créer la salle</button>
        </div>
        <div class="col">
          <h2>Rejoindre une salle</h2>
          <p class="hint">${ui.form.code ? "Tu as été invité : vérifie le code et rejoins." : "Entre le code donné par le maître de salle."}</p>
          <div class="row">
            <input id="f-code" class="code-input" maxlength="5" placeholder="CODE" autocomplete="off" value="${esc(ui.form.code)}">
            <button class="btn" data-act="join" ${ui.busy ? "disabled" : ""}>Rejoindre</button>
          </div>
        </div>
      </div>
      <details class="adv"><summary>Options de connexion</summary>${radios}
        <p class="hint">« En ligne » relie les deux navigateurs en direct (WebRTC). « Même navigateur » sert aux tests : ouvre deux onglets.</p>
      </details>
    </section>

    <section class="card how">
      <h2>Comment ça marche</h2>
      <ol>
        <li>Le maître de salle choisit les <b>indices</b> donnés, si le <b>mensonge</b> est permis, et les générations.</li>
        <li>Un joueur est tiré au sort : il <b>voit 3 vrais starters</b>, proposés à l'autre.</li>
        <li>L'autre ne voit que les <b>indices</b> et choisit. Si le mensonge est permis, le premier peut <b>modifier une donnée</b>.</li>
        <li>Le Pokémon choisi rejoint l'équipe, puis les rôles s'inversent… jusqu'à <b>6 Pokémon chacun</b>.</li>
      </ol>
    </section>`;
}

// ---------- salle ----------
function roomHtml(v) {
  const me = v.me;
  const other = 1 - me;
  let banner = "";
  if (ui.lost) {
    banner = `<div class="banner bad">Connexion à la salle perdue. <button class="link" data-act="rejoin">Se reconnecter</button></div>`;
  } else if (v.players[other] && !v.connected[other]) {
    banner = `<div class="banner">${esc(playerName(v, other))} est déconnecté. La partie reprendra à son retour (même code de salle).</div>`;
  }
  return `
    <header class="room-head">
      <div class="code-chip">Salle <b>${esc(ui.code)}</b></div>
      <button class="btn ghost" data-act="leave">Quitter</button>
    </header>
    ${banner}
    ${v.phase === "lobby" ? lobbyHtml(v) : gameHtml(v)}`;
}

function lobbyHtml(v) {
  const isHost = v.me === 0;
  const guestPresent = !!v.players[1] && v.connected[1];
  const share = isHost
    ? `<section class="card">
         <h2>Invite l'autre joueur</h2>
         <div class="code-big">${esc(ui.code)}</div>
         <div class="row" style="justify-content:center">
           <button class="btn" data-act="copy-code">Copier le code</button>
           <button class="btn" data-act="copy-link">Copier le lien</button>
         </div>
       </section>`
    : "";
  const players = `
    <section class="card">
      <h2>Joueurs</h2>
      <ul class="players">
        <li><span class="dot ${v.connected[0] ? "" : "off"}"></span><b>${esc(playerName(v, 0))}</b> <span class="tag">maître de salle</span>${v.me === 0 ? " <small>(toi)</small>" : ""}</li>
        <li>${
          v.players[1]
            ? `<span class="dot ${v.connected[1] ? "" : "off"}"></span><b>${esc(playerName(v, 1))}</b>${v.me === 1 ? " <small>(toi)</small>" : ""}`
            : `<em>En attente d'un deuxième joueur…</em>`
        }</li>
      </ul>
    </section>`;
  const action = isHost
    ? `<div class="actions"><button class="btn primary" data-act="start" ${guestPresent ? "" : "disabled"}>${guestPresent ? "Lancer la partie" : "En attente d'un joueur…"}</button></div>`
    : `<p class="hint" style="text-align:center">En attente du lancement par ${esc(playerName(v, 0))}…</p>`;
  return `${share}${players}<section class="card">${settingsHtml(v.settings, isHost)}</section>${action}`;
}

function settingsHtml(s, editable) {
  if (!editable) {
    const rules = s.clueRules.map((id) => RULE_MAP[id].name).join(", ");
    const gens = s.generations.map((n) => GENERATIONS.find((g) => g.n === n).label).join(", ");
    return `
      <h2>Règles de la salle</h2>
      <div class="recap">
        <span>Indices : <b>${esc(rules)}</b>${s.randomClue ? " (un seul tiré au hasard à chaque tour" + (s.noRepeatClue ? ", sans répétition)" : ")") : ""}</span>
        ${s.mode === "auction"
          ? `<span>Mode : <b>enchères</b> (budget ${s.budget} ₽, mise min. ${s.minBid} ₽, surenchère min. +${s.minRaise} ₽)</span>`
          : `<span>Mensonge : <b>${s.lying ? "autorisé" : "interdit"}</b></span>`}
        <span>Générations : <b>${esc(gens)}</b></span>
        <span>Mêmes Pokémon revus : <b>${s.noRepeatPokemon ? "jamais" : "possible"}</b></span>
      </div>`;
  }
  const ruleOpts = CLUE_RULES.map(
    (r) => `<label class="opt"><input type="checkbox" data-set="rule" value="${r.id}" ${s.clueRules.includes(r.id) ? "checked" : ""}>
      <b>${esc(r.name)}</b><span></span><small>${esc(r.description)}</small></label>`,
  ).join("");
  const gens = GENERATIONS.map(
    (g) => `<label class="gen"><input type="checkbox" data-set="gen" value="${g.n}" ${s.generations.includes(g.n) ? "checked" : ""}> Gén. ${g.label}</label>`,
  ).join("");
  return `
    <h2>Règles de la salle</h2>
    <div class="settings">
      <div>
        <h3>Mode de jeu</h3>
        <div class="opts">
          <label class="opt"><input type="radio" name="mode" data-set="mode" value="classic" ${s.mode === "classic" ? "checked" : ""}>
            <b>Classique</b><span></span><small>Un joueur voit les vrais starters, l'autre choisit à l'aveugle d'après les indices (mensonge possible).</small></label>
          <label class="opt"><input type="radio" name="mode" data-set="mode" value="auction" ${s.mode === "auction" ? "checked" : ""}>
            <b>Enchères</b><span></span><small>Personne ne voit les starters : seulement les indices. On mise des Pokédollars pour remporter le starter convoité.</small></label>
        </div>
        ${s.mode === "auction" ? `<div class="auction-set">
          <label>Argent de départ <input type="number" data-set="budget" min="1" step="50" value="${s.budget}"></label>
          <label>Mise minimale <input type="number" data-set="minBid" min="1" step="10" value="${s.minBid}"></label>
          <label>Surenchère minimale <input type="number" data-set="minRaise" min="1" step="10" value="${s.minRaise}"></label>
        </div>` : ""}
      </div>
      <div>
        <h3>Indices montrés ${s.mode === "auction" ? "aux deux joueurs" : "à celui qui choisit"}</h3>
        <div class="opts">${ruleOpts}</div>
        <div class="opts" style="margin-top:8px">
          <label class="opt"><input type="checkbox" data-set="random" ${s.randomClue ? "checked" : ""}>
            <b>Un seul indice tiré au hasard</b><span></span><small>À chaque tour, un indice est tiré parmi ceux cochés ci-dessus.</small></label>
          <label class="opt"><input type="checkbox" data-set="noRepeatClue" ${s.noRepeatClue ? "checked" : ""} ${s.randomClue ? "" : "disabled"}>
            <b>Ne pas retomber sur la même règle</b><span></span><small>En mode aléatoire : toutes les règles cochées passent avant qu'une revienne.</small></label>
        </div>
      </div>
      ${s.mode === "auction" ? "" : `<div>
        <h3>Mensonge</h3>
        <div class="opts">
          <label class="opt"><input type="checkbox" data-set="lying" ${s.lying ? "checked" : ""}>
            <b>Autoriser le mensonge</b><span></span><small>Celui qui voit les vrais starters peut modifier UNE donnée avant de les montrer à l'autre.</small></label>
        </div>
      </div>`}
      <div>
        <h3>Générations de Pokémon</h3>
        <div class="gens">${gens}</div>
        <div class="opts" style="margin-top:8px">
          <label class="opt"><input type="checkbox" data-set="noRepeatPokemon" ${s.noRepeatPokemon ? "checked" : ""}>
            <b>Ne jamais proposer deux fois le même Pokémon</b><span></span><small>Les 36 starters de la partie sont tous différents (il faut assez de générations cochées).</small></label>
        </div>
      </div>
    </div>`;
}

function readSettings() {
  const checked = (sel) => [...app.querySelectorAll(`${sel}:checked`)];
  const num = (k) => Number(app.querySelector(`[data-set="${k}"]`)?.value);
  const mode = checked('[data-set="mode"]')[0]?.value ?? "classic";
  return {
    mode,
    ...(mode === "auction" && app.querySelector('[data-set="budget"]') ? { budget: num("budget"), minBid: num("minBid"), minRaise: num("minRaise") } : {}),
    clueRules: checked('[data-set="rule"]').map((e) => e.value),
    randomClue: checked('[data-set="random"]').length > 0,
    noRepeatClue: checked('[data-set="noRepeatClue"]').length > 0,
    noRepeatPokemon: checked('[data-set="noRepeatPokemon"]').length > 0,
    ...(app.querySelector('[data-set="lying"]') ? { lying: checked('[data-set="lying"]').length > 0 } : {}),
    generations: checked('[data-set="gen"]').map((e) => Number(e.value)),
  };
}

// ---------- partie ----------
function gameHtml(v) {
  const me = v.me;
  let role = "";
  if (v.phase === "finished") role = "Partie terminée";
  else if (v.mode === "auction") role = "Enchères à l'aveugle";
  else if (v.viewer === me) role = "Tu vois les vrais starters";
  else role = "Tu choisis à l'aveugle";

  const first =
    v.round === 0 && ["drawing", "examine", "choose", "auction"].includes(v.phase)
      ? `<p class="hint" style="margin:0">Tirage au sort : <b>${esc(playerName(v, v.starter))}</b> ${v.mode === "auction" ? "ouvre les enchères en premier" : "voit les starters en premier"}.</p>`
      : "";

  const s = v.settings;
  const recap = `<div class="recap">
      <span>Indices : <b>${esc(s.clueRules.map((id) => RULE_MAP[id].name).join(", "))}</b>${s.randomClue ? " (1 au hasard)" : ""}</span>
      ${s.mode === "auction" ? `<span>Enchères : mise min. <b>${s.minBid} ₽</b>, surenchère min. <b>+${s.minRaise} ₽</b></span>` : `<span>Mensonge : <b>${s.lying ? "autorisé" : "interdit"}</b></span>`}
      ${s.noRepeatPokemon ? "<span>Pas de Pokémon en double</span>" : ""}
    </div>`;

  const status =
    v.phase === "finished"
      ? ""
      : `<div class="status"><div class="round">Tour <b>${v.round + 1}</b>${v.mode === "auction" ? "" : ` / ${v.totalRounds}`}</div><div class="role">${role}</div></div>${first}${recap}`;

  return `${status}
    <div class="teams">${trayHtml(v, 0)}${trayHtml(v, 1)}</div>
    ${panelHtml(v)}`;
}

function trayHtml(v, i) {
  const team = v.players[i]?.team ?? [];
  const slots = Array.from({ length: v.settings.teamSize }, (_, k) => {
    const p = team[k];
    return p
      ? `<div class="tslot filled" title="${esc(displayName(p))}"><img src="${esc(p.icon)}" alt="${esc(displayName(p))}"><span>${esc(displayName(p))}</span></div>`
      : `<div class="tslot"><span>?</span></div>`;
  }).join("");
  return `<div class="tray ${i === v.me ? "me" : ""}">
    <h3>${esc(playerName(v, i))}${i === v.me ? " (toi)" : ""} <small>${team.length}/${v.settings.teamSize}</small>${v.mode === "auction" ? ` <span class="money" title="Pokédollars restants">💰 ${v.players[i]?.money ?? 0} ₽</span>` : ""}</h3>
    <div class="tslots" style="grid-template-columns:repeat(${v.settings.teamSize},1fr)">${slots}</div>
  </div>`;
}

function panelHtml(v) {
  const me = v.me;
  const other = 1 - me;
  const rulesText = v.rules ? v.rules.map((id) => RULE_MAP[id].name).join(", ") : "";

  switch (v.phase) {
    case "drawing":
      return `<div class="panel center">
        ${v.drawError
          ? `<p><b>Tirage impossible :</b> ${esc(v.drawError)}</p>${me === 0 ? `<button class="btn primary" data-act="retry">Réessayer</button>` : `<p class="hint">Le maître de salle peut relancer le tirage.</p>`}`
          : `<div class="spinner"></div><p>Tirage des starters…</p>`}
      </div>`;

    case "auction":
      return auctionPanelHtml(v);

    case "examine":
      if (v.viewer === me) {
        return `<div class="panel">
          <p class="intro">Tu vois les <b>${v.options.length} starters</b> proposés à <b>${esc(playerName(v, other))}</b>. Il ne verra que : <b>${esc(rulesText)}</b>.
          ${v.settings.lying ? " Le mensonge est autorisé : tu peux modifier <b>une seule donnée</b> (bouton « Modifier »)." : ""}
          ${v.rules.includes("ability") ? " Pour le talent, <b>tu choisis lequel montrer</b> parmi les vrais talents (ce n'est pas un mensonge)." : ""}</p>
          ${cardsHtml(v, "edit")}
          <div class="actions"><button class="btn primary" data-act="examine-done">Envoyer les indices à ${esc(playerName(v, other))}</button></div>
        </div>`;
      }
      return `<div class="panel center"><div class="spinner"></div>
        <p><b>${esc(playerName(v, v.viewer))}</b> prépare tes starters…</p>
        <p class="hint">Tu verras bientôt les indices : ${esc(v.settings.randomClue ? "un indice tiré au hasard" : v.settings.clueRules.map((id) => RULE_MAP[id].name).join(", "))}.</p></div>`;

    case "choose":
      if (v.chooser === me) {
        return `<div class="panel">
          <p class="intro">Voici les indices sur tes starters (<b>${esc(rulesText)}</b>)${v.settings.lying ? " — attention, <b>" + esc(playerName(v, v.viewer)) + "</b> a peut-être menti" : ""}. Choisis celui qui rejoindra ton équipe.</p>
          ${cardsHtml(v, "pick")}
        </div>`;
      }
      return `<div class="panel">
        <p class="intro"><b>${esc(playerName(v, v.chooser))}</b> étudie les indices que tu lui as envoyés…</p>
        ${cardsHtml(v, "view")}
      </div>`;

    case "reveal": {
      if (v.mode === "auction") return auctionRevealHtml(v);
      const picked = v.options[v.picked].pokemon;
      const lie = v.lie;
      let note = "";
      if (lie) {
        const real = v.options[lie.option].realItems.find((r) => r.key === lie.key);
        const shown = v.options[lie.option].items.find((r) => r.key === lie.key);
        const what = shown.kind === "audio"
          ? `le cri joué n'était pas celui du starter ${LETTERS[lie.option]} (les deux cris sont réécoutables ci-dessous)`
          : `${esc(real.label)} annoncé ${esc(formatItem(shown))} au lieu de ${esc(formatItem(real))}`;
        note = `<p class="lie-note"><b>${esc(playerName(v, v.viewer))} a menti</b> sur le starter ${LETTERS[lie.option]} : ${what}.</p>`;
      } else if (v.settings.lying) {
        note = `<p class="lie-note">${esc(playerName(v, v.viewer))} n'a pas menti ce tour-ci.</p>`;
      }
      const last = v.round + 1 >= v.totalRounds;
      const waiting = v.ready[me];
      return `<div class="panel">
        <p class="verdict"><b>${esc(playerName(v, v.chooser))}</b> choisit <b>${esc(displayName(picked))}</b> !</p>
        ${note}
        ${cardsHtml(v, "reveal")}
        <div class="actions"><button class="btn primary" data-act="ready" ${waiting ? "disabled" : ""}>${
          waiting ? `En attente de ${esc(playerName(v, other))}…` : last ? "Voir les équipes" : "Tour suivant"
        }</button></div>
      </div>`;
    }

    case "finished":
      return `<div class="panel center">
        <h2>Les équipes sont prêtes !</h2>
        <p class="hint">Exporte ton équipe au format Pokémon Showdown (noms d'espèces seulement : à compléter avec attaques et objets).</p>
        <div class="actions">
          <button class="btn primary" data-act="copy-team">Copier mon équipe (Showdown)</button>
          <button class="btn" data-act="copy-both">Copier les deux équipes</button>
          ${me === 0 ? `<button class="btn" data-act="restart">Nouvelle partie</button>` : `<span class="hint">${esc(playerName(v, 0))} peut relancer une partie.</span>`}
        </div>
      </div>`;
  }
  return "";
}

// ---------- enchères ----------
function auctionPanelHtml(v) {
  const me = v.me, other = 1 - me, au = v.auction, s = v.settings;
  const myMoney = v.players[me].money;
  const rulesText = v.rules.map((id) => RULE_MAP[id].name).join(", ");
  const input = (min, value) =>
    `<input id="bid-input" class="bid-input" type="number" min="${min}" max="${myMoney}" step="1" value="${Math.min(value, myMoney)}" aria-label="Mise en Pokédollars"> ₽`;

  let intro;
  if (au.bid === null) {
    intro = au.turn === me
      ? `<p class="intro">À toi d'ouvrir : choisis un starter d'après les indices (<b>${esc(rulesText)}</b>) et mise dessus (minimum <b>${s.minBid} ₽</b>, tu as <b>${myMoney} ₽</b>).
         <span class="bid-open">${input(s.minBid, s.minBid)}</span></p>`
      : `<p class="intro"><b>${esc(playerName(v, au.turn))}</b> choisit un starter et ouvre les enchères… Indices : <b>${esc(rulesText)}</b>.</p>`;
  } else {
    const minNext = au.bid + s.minRaise;
    const chosen = `le starter <b>${LETTERS[au.option]}</b>`;
    intro = au.turn === me
      ? `<p class="intro"><b>${esc(playerName(v, other))}</b> mise <b>${au.bid} ₽</b> sur ${chosen}. Tu peux surenchérir (minimum <b>${minNext} ₽</b>, tu as <b>${myMoney} ₽</b>) ou le lui laisser.</p>
         <div class="actions bid-actions">${input(minNext, minNext)}
           <button class="btn primary" data-act="bid">Surenchérir</button>
           <button class="btn" data-act="pass">Laisser à ${esc(playerName(v, other))} (${au.bid} ₽)</button></div>`
      : `<p class="intro">Tu as misé <b>${au.bid} ₽</b> sur ${chosen}. <b>${esc(playerName(v, other))}</b> réfléchit : il peut surenchérir ou te le laisser…</p>`;
  }
  return `<div class="panel">${intro}${cardsHtml(v, "auction")}</div>`;
}

function auctionRevealHtml(v) {
  const me = v.me, other = 1 - me, au = v.auction;
  const picked = v.options[v.picked].pokemon;
  // dernier tour : plus personne ne pourra ouvrir (équipe pleine ou plus assez d'argent)
  const last = !v.players.some((p) => p.team.length < v.settings.teamSize && p.money >= v.settings.minBid);
  const waiting = v.ready[me];
  return `<div class="panel">
    <p class="verdict"><b>${esc(playerName(v, au.winner))}</b> remporte <b>${esc(displayName(picked))}</b> pour <b>${au.price} ₽</b> !</p>
    ${cardsHtml(v, "reveal")}
    <div class="actions"><button class="btn primary" data-act="ready" ${waiting ? "disabled" : ""}>${
      waiting ? `En attente de ${esc(playerName(v, other))}…` : last ? "Voir les équipes" : "Tour suivant"
    }</button></div>
  </div>`;
}

// ---------- cartes de starters ----------
function cardsHtml(v, mode) {
  return `<div class="cards">${v.options.map((_, i) => cardHtml(v, i, mode)).join("")}</div>`;
}

function cardHtml(v, i, mode) {
  const o = v.options[i];
  const p = o.pokemon;
  const picked = v.picked === i;
  const editable = mode === "edit" && v.settings.lying;

  const head = p
    ? `<div class="poke"><img class="art" src="${esc(p.art)}" alt="${esc(displayName(p))}" loading="lazy">
         <div class="pname"><b>${esc(displayName(p))}</b><small>${esc(prettyName(p.name))} · ${dexNumber(p)}</small></div></div>`
    : `<div class="poke"><div class="art q">?</div><div class="pname"><b>Starter ${LETTERS[i]}</b><small>Identité cachée</small></div></div>`;

  const rows = o.items
    .map((it) => {
      const real = o.realItems?.find((r) => r.key === it.key);
      const lied = !!(it.lied && real);
      const isEditing = ui.editing && ui.editing.opt === i && ui.editing.key === it.key;
      const canLie = editable && it.lieable !== false;
      const canPick = mode === "edit" && !!it.alternatives?.length && !lied;

      let value;
      if (canPick) {
        value = `<select class="pick" data-pick data-opt="${i}" data-key="${esc(it.key)}" aria-label="${esc(it.label)}">${it.alternatives
          .map((a) => `<option value="${esc(a)}" ${a === it.value ? "selected" : ""}>${esc(a)}</option>`)
          .join("")}</select>`;
      } else if (lied) {
        value = `<s>${valueHtml(real)}</s><b class="fake">${valueHtml(it)}</b>`;
        if (mode === "reveal") value += ` <span class="tag lie">menti</span>`;
      } else {
        value = valueHtml(it);
      }

      let ctl = "";
      if (canLie && !isEditing) {
        ctl = `<button class="mini" data-act="lie-edit" data-opt="${i}" data-key="${esc(it.key)}">Modifier</button>`;
        if (lied) ctl += `<button class="mini" data-act="lie-clear" title="Annuler le mensonge">↩</button>`;
      }
      const editor = isEditing && real ? editorHtml(it, real) : "";
      return `<li><span class="k">${esc(it.label)}</span><span class="v">${value}</span><span class="ctl">${ctl}</span>${editor}</li>`;
    })
    .join("");

  const au = v.auction;
  const canOpen = mode === "auction" && au && au.bid === null && au.turn === v.me;
  const chosenByAuction = mode === "auction" && au && au.option === i;
  const open = canOpen ? `<button class="btn primary" data-act="bid-open" data-i="${i}">Miser sur ce starter</button>` : "";
  const pick = open || (mode === "pick" ? `<button class="btn primary" data-act="pick" data-i="${i}">Choisir ce starter</button>` : "");
  const cls = `poke-card${picked || chosenByAuction ? " picked" : ""}${mode === "reveal" && v.picked !== null && !picked ? " dim" : ""}`;
  return `<div class="${cls}"><span class="badge">${LETTERS[i]}</span>${head}<ul class="clues">${rows}</ul>${pick}</div>`;
}

// Affichage d'une donnée selon son type : texte, bouton « écouter » ou image.
function valueHtml(it) {
  if (it.kind === "audio") return `<button class="mini play" data-act="play" data-src="${esc(it.value)}">🔊 Écouter</button>`;
  if (it.kind === "image") return `<img class="crop" src="${esc(it.value)}" alt="Extrait du sprite">`;
  return esc(formatItem(it));
}

function editorHtml(item, real) {
  let input;
  if (item.kind === "text") {
    input = `<input id="lie-input" type="text" maxlength="40" placeholder="Texte annoncé à la place de « ${esc(real.value)} »">`;
  } else if (item.kind === "audio") {
    input = `<input id="lie-input" type="number" min="1" max="${item.max ?? 1025}" step="1" placeholder="N° du Pokémon dont le cri sera joué">`;
  } else if (item.kind === "choice") {
    const current = item.value !== real.value ? item.value : item.choices.find((c) => c.value !== real.value)?.value;
    input = `<select id="lie-input">${item.choices
      .map(
        (c) => `<option value="${esc(c.value)}" ${c.value === real.value ? "disabled" : ""} ${c.value === current ? "selected" : ""}>${esc(c.label)}${c.value === real.value ? " (vrai)" : ""}</option>`,
      )
      .join("")}</select>`;
  } else {
    input = `<input id="lie-input" type="number" step="${item.integer ? 1 : 0.1}" min="${item.min ?? ""}" value="${esc(item.value)}">`;
  }
  return `<div class="editor">${input}<button class="mini primary" data-act="lie-apply">Appliquer</button><button class="mini" data-act="lie-cancel">Annuler</button></div>`;
}

// =====================================================================
// Actions
// =====================================================================
const send = (action) => ui.client?.send(action);

function currentName() {
  const el = document.getElementById("f-name");
  if (el) ui.form.name = el.value;
  const name = ui.form.name.trim();
  if (name) saveName(name);
  return name;
}

function setView(v) {
  ui.view = v;
  render();
}

async function createRoom() {
  if (ui.busy) return;
  const name = currentName() || "Maître de salle";
  ui.busy = true;
  render();
  try {
    const room = new HostRoom({
      repo,
      prepare: prepareExtras,
      transport: getTransport(ui.form.transport),
      hostName: name,
      settings: {},
      onUpdate: (v) => { if (ui.client === room) setView(v); },
      onNotice: toast,
    });
    ui.client = room;
    ui.code = await room.open();
    ui.screen = "room";
    ui.lost = null;
    ui.view = room.game.view(0);
  } catch (e) {
    ui.client = null;
    toast(e.message || "Impossible de créer la salle.");
  } finally {
    ui.busy = false;
    render();
  }
}

async function joinRoom() {
  if (ui.busy) return;
  const name = currentName() || "Invité";
  const code = normalizeCode(document.getElementById("f-code")?.value ?? ui.form.code);
  ui.form.code = code;
  if (code.length < 4) { toast("Entre le code de la salle."); return; }
  ui.busy = true;
  render();
  try {
    const session = new GuestSession({
      transport: getTransport(ui.form.transport),
      code,
      name,
      onView: (v) => { if (ui.client === session) { ui.lost = null; setView(v); } },
      onNotice: toast,
      onClose: (why) => {
        if (ui.client !== session) return;
        if (why === "full") { leave(); return; }
        ui.lost = why;
        render();
      },
    });
    await session.join();
    ui.client = session;
    ui.code = code;
    ui.screen = "room";
    ui.view = null;
    ui.lost = null;
  } catch (e) {
    toast(e.message || "Impossible de rejoindre la salle.");
  } finally {
    ui.busy = false;
    render();
  }
}

function leave() {
  const c = ui.client;
  ui.client = null;
  c?.close();
  Object.assign(ui, { screen: "home", view: null, code: null, editing: null, lost: null, busy: false });
  render();
}

// Un seul son à la fois ; le navigateur peut refuser (format .ogg sur Safari, hors ligne…).
let currentAudio = null;
function playCry(src) {
  try {
    currentAudio?.pause();
    currentAudio = new Audio(src);
    currentAudio.play().catch(() => toast("Impossible de jouer ce cri (réseau ou format non pris en charge par ce navigateur)."));
  } catch {
    toast("Impossible de jouer ce cri.");
  }
}

app.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const v = ui.view;
  switch (el.dataset.act) {
    case "create": return createRoom();
    case "join": return joinRoom();
    case "rejoin": return joinRoom();
    case "leave": return leave();
    case "copy-code": return copy(ui.code, "Code copié.");
    case "copy-link": {
      const t = ui.form.transport === CONFIG.transport ? "" : `&transport=${ui.form.transport}`;
      return copy(`${location.origin}${location.pathname}?room=${ui.code}${t}`, "Lien copié.");
    }
    case "start": return send({ type: "start" });
    case "retry": return send({ type: "retryDraw" });
    case "restart": return send({ type: "restart" });
    case "examine-done":
      ui.editing = null;
      return send({ type: "examineDone" });
    case "pick": return send({ type: "pick", index: Number(el.dataset.i) });
    case "ready": return send({ type: "ready" });

    case "lie-edit":
      ui.editing = { opt: Number(el.dataset.opt), key: el.dataset.key };
      return render();
    case "lie-cancel":
      ui.editing = null;
      return render();
    case "lie-clear":
      return send({ type: "lie", clear: true });
    case "lie-apply": {
      const value = document.getElementById("lie-input")?.value;
      const { opt, key } = ui.editing;
      ui.editing = null;
      render();
      return send({ type: "lie", option: opt, key, value });
    }

    case "copy-team": return copy(showdownTeam(v.players[v.me]?.team ?? []), "Équipe copiée (format Showdown).");
    case "copy-both": return copy(showdownBoth(v.players), "Équipes copiées (format Showdown).");
    case "play": return playCry(el.dataset.src);
    case "bid-open":
      return send({ type: "bid", option: Number(el.dataset.i), amount: document.getElementById("bid-input")?.value });
    case "bid": return send({ type: "bid", amount: document.getElementById("bid-input")?.value });
    case "pass": return send({ type: "pass" });
  }
});

app.addEventListener("change", (e) => {
  if (e.target.matches('[data-set]') && ui.view?.me === 0) send({ type: "settings", settings: readSettings() });
  if (e.target.matches("[data-pick]")) send({ type: "clueChoice", option: Number(e.target.dataset.opt), key: e.target.dataset.key, value: e.target.value });
  if (e.target.name === "transport") ui.form.transport = e.target.value;
});

app.addEventListener("input", (e) => {
  if (e.target.id === "f-name") ui.form.name = e.target.value;
  if (e.target.id === "f-code") {
    ui.form.code = normalizeCode(e.target.value);
    e.target.value = ui.form.code;
  }
});

app.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  if (e.target.id === "f-code") joinRoom();
  else if (e.target.id === "bid-input") app.querySelector('[data-act="bid"]')?.click();
  else if (e.target.id === "lie-input") app.querySelector('[data-act="lie-apply"]')?.click();
});

document.getElementById("btn-clear-cache").addEventListener("click", async () => {
  await cache.clear();
  toast("Cache vidé : les Pokémon seront rechargés.");
});

// Ferme proprement la connexion quand on quitte la page.
addEventListener("pagehide", () => ui.client?.close());

render();
