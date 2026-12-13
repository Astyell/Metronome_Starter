// =====================================================================
// game.js — la partie, sous forme de machine d'états PURE (ni réseau,
// ni DOM, ni API) : facile à tester et à faire évoluer.
//
// Déroulement :
//   lobby → [drawing → examine → choose → reveal] × (2 × teamSize) → finished
//
// À chaque tour, un joueur est le « voyant » (viewer) : il voit les vrais
// starters et, si le mensonge est activé, peut modifier UNE donnée. L'autre
// est le « choisisseur » (chooser) : il ne voit que les indices et en choisit
// un, qui rejoint son équipe. Les rôles alternent à chaque tour.
//
// Le joueur 0 est le maître de salle (hôte). `view(player)` produit ce que
// chaque joueur a le droit de voir : le choisisseur ne reçoit jamais
// l'identité des starters avant la révélation.
// =====================================================================

import { CLUE_RULES, GENERATIONS, RULE_MAP, buildClue, validateValue } from "./clues.js";
import { pick, shuffle } from "../util.js";

export class GameError extends Error {}

export const DEFAULT_SETTINGS = {
  clueRules: ["types"],                       // indices montrés au choisisseur
  randomClue: false,                          // un seul indice tiré au sort par tour
  noRepeatClue: false,                        // en mode aléatoire : ne pas retomber sur la même règle avant d'avoir fait le tour
  noRepeatPokemon: false,                     // ne jamais proposer deux fois le même Pokémon
  lying: false,                               // mensonge autorisé ?
  generations: GENERATIONS.map((g) => g.n),   // pool de Pokémon
  mode: "classic",                            // "classic" (voyant / choisisseur) ou "auction" (enchères à l'aveugle)
  budget: 1500,                               // enchères : argent de départ de chaque joueur (X)
  minBid: 50,                                 // enchères : mise minimale d'ouverture (Y)
  minRaise: 50,                               // enchères : surenchère minimale (Z)
  teamSize: 6,
  options: 3,                                 // starters proposés par tour
};

export function normalizeSettings(input = {}) {
  const s = { ...DEFAULT_SETTINGS, ...input };
  const rules = [...new Set(s.clueRules)].filter((id) => RULE_MAP[id]);
  const gens = [...new Set(s.generations)].filter((n) => GENERATIONS.some((g) => g.n === n));
  const clamp = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : d);
  return {
    clueRules: CLUE_RULES.map((r) => r.id).filter((id) => rules.includes(id)).length
      ? CLUE_RULES.map((r) => r.id).filter((id) => rules.includes(id))
      : [...DEFAULT_SETTINGS.clueRules],
    randomClue: !!s.randomClue,
    noRepeatClue: !!s.noRepeatClue,
    noRepeatPokemon: !!s.noRepeatPokemon,
    lying: !!s.lying,
    generations: gens.length ? gens.sort((a, b) => a - b) : [...DEFAULT_SETTINGS.generations],
    mode: s.mode === "auction" ? "auction" : "classic",
    budget: clamp(s.budget, 1, 1000000, 1500),
    minBid: clamp(s.minBid, 1, Math.min(1000000, clamp(s.budget, 1, 1000000, 1500)), 50),
    minRaise: clamp(s.minRaise, 1, 1000000, 50),
    teamSize: clamp(s.teamSize, 1, 6, 6),
    options: clamp(s.options, 2, 6, 3),
  };
}

/** Tire `count` numéros de Pokémon dans les générations choisies, hors `used`. */
export function drawIds(settings, used, count, rng = Math.random, maxId = 1025) {
  const pool = [];
  for (const g of GENERATIONS) {
    if (!settings.generations.includes(g.n)) continue;
    for (let id = g.from; id <= Math.min(g.to, maxId); id++) if (!used.has(id)) pool.push(id);
  }
  return shuffle(pool, rng).slice(0, count);
}

/** Nombre de Pokémon distincts disponibles dans les générations choisies. */
export function poolSize(settings, maxId = 1025) {
  return GENERATIONS.filter((g) => settings.generations.includes(g.n))
    .reduce((n, g) => n + Math.max(0, Math.min(g.to, maxId) - g.from + 1), 0);
}

/** Les données telles que les voit le choisisseur (avec le mensonge appliqué). */
export function shownItems(option, lie, index) {
  return option.items.map((it) =>
    lie && lie.option === index && lie.key === it.key ? { ...it, value: lie.value, lied: true } : it,
  );
}

export class Game {
  constructor(settings = {}, rng = Math.random, maxId = 1025) {
    this.rng = rng;
    this.maxId = maxId;
    this.settings = normalizeSettings(settings);
    this.players = [{ name: "Maître de salle", team: [], money: 0 }, null];
    this.connected = [true, false];
    this.reset();
  }

  /** Retour au salon (garde les joueurs et les réglages). */
  reset() {
    this.phase = "lobby";
    this.round = 0;
    this.starter = null;
    this.used = new Set();        // Pokémon choisis
    this.seen = new Set();        // Pokémon proposés (option « jamais deux fois le même »)
    this.usedRules = new Set();   // règles déjà tirées (option « pas deux fois la même règle »)
    this.current = null;
    this.needsDraw = false;
    this.drawError = null;
    this.ready = [false, false];
    for (const p of this.players) if (p) { p.team = []; p.money = this.settings.budget; }
  }

  get isAuction() { return this.settings.mode === "auction"; }

  /** Enchères : qui ouvre le tour ? Le joueur « à son tour », sinon l'autre ; null = personne ne peut → fin. */
  nextOpener() {
    const nominal = (this.starter + this.round) % 2;
    for (const p of [nominal, 1 - nominal]) {
      if (this.players[p].team.length < this.settings.teamSize && this.players[p].money >= this.settings.minBid) return p;
    }
    return null;
  }
  /** Enchères : ce joueur peut-il miser au moins `amount` ? */
  canAfford(player, amount) {
    return this.players[player].team.length < this.settings.teamSize && this.players[player].money >= amount;
  }
  #awardAuction() {
    const a = this.current.auction;
    const option = this.current.options[a.option];
    const winner = a.lastBidder;
    this.players[winner].money -= a.bid;
    this.players[winner].team.push(option.pokemon);
    this.used.add(option.pokemon.id);
    this.current.picked = a.option;
    this.current.winner = winner;
    this.current.price = a.bid;
    this.phase = "reveal";
    this.ready = [false, false];
  }

  get totalRounds() { return this.settings.teamSize * 2; }
  /** Numéros à ne pas retirer. */
  excludedIds() { return this.settings.noRepeatPokemon ? new Set([...this.seen, ...this.used]) : new Set(this.used); }
  get viewer() { return this.starter === null || this.isAuction ? null : (this.starter + this.round) % 2; }
  get chooser() { return this.viewer === null ? null : 1 - this.viewer; }

  // --- joueurs ------------------------------------------------------
  setHostName(name) {
    this.players[0].name = cleanName(name, "Maître de salle");
  }
  joinGuest(name) {
    if (!this.players[1]) this.players[1] = { name: cleanName(name, "Invité"), team: [], money: this.settings.budget };
    else if (this.phase === "lobby") this.players[1].name = cleanName(name, "Invité");
    this.connected[1] = true;
  }
  setConnected(player, value) {
    this.connected[player] = value;
    if (!value && player === 1 && this.phase === "lobby") this.players[1] = null;
  }

  // --- actions --------------------------------------------------------
  /** Applique l'action d'un joueur ; lève GameError si elle est invalide. */
  apply(player, a) {
    const need = (cond, msg = "Action impossible maintenant.") => {
      if (!cond) throw new GameError(msg);
    };
    const isHost = player === 0;

    switch (a?.type) {
      case "settings":
        need(isHost && this.phase === "lobby", "Seul le maître de salle peut changer les règles, avant le début.");
        this.settings = normalizeSettings({ ...this.settings, ...a.settings });
        return;

      case "start":
        need(isHost && this.phase === "lobby", "Seul le maître de salle peut lancer la partie.");
        need(this.players[1] && this.connected[1], "Il faut un deuxième joueur.");
        if (this.settings.noRepeatPokemon) {
          const needed = this.totalRounds * this.settings.options;
          const pool = poolSize(this.settings, this.maxId);
          need(pool >= needed, `Pas assez de Pokémon pour ne jamais en revoir un : ${needed} nécessaires, ${pool} dans les générations choisies.`);
        }
        this.starter = Math.floor(this.rng() * 2); // le premier « voyant » est tiré au sort
        this.round = 0;
        for (const p of this.players) p.money = this.settings.budget;
        this.phase = "drawing";
        this.needsDraw = true;
        return;

      case "retryDraw":
        need(isHost && this.phase === "drawing" && !this.needsDraw);
        this.drawError = null;
        this.needsDraw = true;
        return;

      case "bid": {
        need(this.isAuction && this.phase === "auction", "Pas d'enchère en cours.");
        const au = this.current.auction;
        need(player === au.turn, "Ce n'est pas à toi de miser.");
        const amount = Number(a.amount);
        need(Number.isInteger(amount), "La mise doit être un nombre entier.");
        const { minBid, minRaise } = this.settings;
        if (au.bid === null) {
          // ouverture : on choisit un starter et on mise dessus
          need(this.current.options[a.option], "Starter inconnu.");
          need(amount >= minBid, `Mise minimale : ${minBid}.`);
          need(amount <= this.players[player].money, "Tu n'as pas assez d'argent.");
          au.option = a.option;
        } else {
          need(amount >= au.bid + minRaise, `Il faut miser au moins ${au.bid + minRaise}.`);
          need(amount <= this.players[player].money, "Tu n'as pas assez d'argent.");
        }
        au.bid = amount;
        au.lastBidder = player;
        au.turn = 1 - player;
        // l'autre ne peut plus surenchérir (argent ou équipe pleine) : le Pokémon est à celui qui vient de miser
        if (!this.canAfford(au.turn, amount + minRaise)) this.#awardAuction();
        return;
      }

      case "pass": {
        need(this.isAuction && this.phase === "auction", "Pas d'enchère en cours.");
        const au = this.current.auction;
        need(player === au.turn && au.bid !== null, "Tu ne peux pas laisser maintenant.");
        this.#awardAuction();
        return;
      }

      case "lie": {
        need(!this.isAuction, "Pas de mensonge dans le mode enchères.");
        need(this.phase === "examine" && player === this.viewer);
        need(this.settings.lying, "Le mensonge n'est pas autorisé dans cette salle.");
        if (a.clear) { this.current.lie = null; return; }
        const option = this.current.options[a.option];
        need(option, "Starter inconnu.");
        const item = option.items.find((it) => it.key === a.key);
        need(item, "Donnée inconnue.");
        let value;
        try { value = validateValue(item, a.value); } catch (e) { throw new GameError(e.message); }
        need(value !== item.value, "C'est la vraie valeur : ce n'est pas un mensonge.");
        this.current.lie = { option: a.option, key: a.key, value };
        return;
      }

      case "clueChoice": {
        // Le voyant choisit QUELLE vraie valeur montrer (ex. quel talent) : ce n'est pas un mensonge.
        need(this.phase === "examine" && player === this.viewer);
        const option = this.current.options[a.option];
        need(option, "Starter inconnu.");
        const item = option.items.find((it) => it.key === a.key);
        need(item?.alternatives, "Cette donnée n'a pas de choix possible.");
        need(item.alternatives.includes(a.value), "Valeur non autorisée.");
        item.value = a.value;
        if (this.current.lie?.option === a.option && this.current.lie.key === a.key) this.current.lie = null;
        return;
      }

      case "examineDone":
        need(this.phase === "examine" && player === this.viewer);
        this.phase = "choose";
        return;

      case "pick": {
        need(this.phase === "choose" && player === this.chooser, "Ce n'est pas à toi de choisir.");
        const option = this.current.options[a.index];
        need(option, "Starter inconnu.");
        this.current.picked = a.index;
        this.players[player].team.push(option.pokemon);
        this.used.add(option.pokemon.id);
        this.phase = "reveal";
        this.ready = [false, false];
        return;
      }

      case "ready":
        need(this.phase === "reveal");
        this.ready[player] = true;
        if (this.ready[0] && this.ready[1]) {
          this.round++;
          this.current = null;
          this.ready = [false, false];
          const over = this.isAuction ? this.nextOpener() === null : this.round >= this.totalRounds;
          if (over) this.phase = "finished";
          else { this.phase = "drawing"; this.needsDraw = true; }
        }
        return;

      case "restart":
        need(isHost && this.phase === "finished", "Seul le maître de salle peut relancer, une fois la partie finie.");
        this.reset();
        return;

      default:
        throw new GameError("Action inconnue.");
    }
  }

  /** Démarre un tour avec les Pokémon tirés (appelé par la salle après le tirage). */
  startRound(pokemons, extras = []) {
    if (!this.needsDraw) throw new GameError("Pas de tirage attendu.");
    let rules = this.settings.clueRules.filter((id) => pokemons.every((p, i) => RULE_MAP[id].items(p, extras[i] ?? {}).length));
    if (!rules.length) rules = ["dex"];
    if (this.settings.randomClue) {
      let candidates = rules;
      if (this.settings.noRepeatClue) {
        candidates = rules.filter((id) => !this.usedRules.has(id));
        if (!candidates.length) { this.usedRules.clear(); candidates = rules; } // tour complet : on recommence
      }
      rules = [pick(candidates, this.rng)];
      this.usedRules.add(rules[0]);
    }
    pokemons.forEach((p) => this.seen.add(p.id));
    this.current = {
      rules,
      options: pokemons.map((pokemon, i) => ({ pokemon, items: buildClue(rules, pokemon, extras[i] ?? {}) })),
      lie: null,
      picked: null,
    };
    if (this.isAuction) {
      const opener = this.nextOpener();
      this.current.auction = { opener, turn: opener, option: null, bid: null, lastBidder: null };
    }
    this.phase = this.isAuction ? "auction" : "examine";
    this.needsDraw = false;
    this.drawError = null;
  }

  // --- ce que voit chaque joueur --------------------------------------
  view(player) {
    const v = {
      me: player,
      phase: this.phase,
      settings: this.settings,
      round: this.round,
      totalRounds: this.totalRounds,
      starter: this.starter,
      viewer: this.viewer,
      chooser: this.chooser,
      mode: this.settings.mode,
      players: this.players.map((p) => p && { name: p.name, team: p.team, money: p.money }),
      auction: null,
      connected: [...this.connected],
      needsDraw: this.needsDraw,
      drawError: this.drawError,
      ready: [...this.ready],
      rules: null,
      options: null,
      lie: null,
      picked: null,
    };

    if (this.current && ["examine", "auction", "choose", "reveal"].includes(this.phase)) {
      const iAmViewer = player === this.viewer;
      const full = (!this.isAuction && iAmViewer) || this.phase === "reveal"; // le choisisseur n'apprend rien avant la révélation
      v.rules = this.current.rules;
      v.lie = full ? this.current.lie : null;
      v.picked = this.phase === "reveal" ? this.current.picked : null;
      if (this.isAuction) {
        const { opener, turn, option, bid, lastBidder } = this.current.auction;
        v.auction = { opener, turn, option, bid, lastBidder,
          winner: this.phase === "reveal" ? this.current.winner : null,
          price: this.phase === "reveal" ? this.current.price : null };
      }
      if (!(this.phase === "examine" && !iAmViewer)) {
        v.options = this.current.options.map((o, i) => {
          const items = shownItems(o, this.current.lie, i);
          if (!full) {
            // le choisisseur ne doit pas pouvoir deviner qu'une donnée a été modifiée
            return { items: items.map(({ lied, alternatives, ...rest }) => rest) };
          }
          return { items, pokemon: o.pokemon, realItems: o.items };
        });
      }
    }
    return v;
  }
}

function cleanName(name, fallback) {
  const n = String(name ?? "").trim().slice(0, 24);
  return n || fallback;
}
