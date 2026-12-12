// =====================================================================
// room.js — la salle côté réseau.
//
// L'HÔTE (maître de salle) détient la partie (Game) : c'est la seule source
// de vérité. Il reçoit les actions de l'invité, les applique, tire les
// Pokémon via le repository, puis envoie à chacun SA vue filtrée
// (game.view(joueur)). L'invité n'est qu'un afficheur + des boutons.
//
// Protocole (messages JSON) :
//   invité → hôte : { t: "join", name }  ·  { t: "action", action }
//   hôte → invité : { t: "view", view }  ·  { t: "error", message }  ·  { t: "full" }
// =====================================================================

import { CONFIG } from "../config.js";
import { Game, GameError, drawIds } from "../game/game.js";

// Règles dont les données sont préparées par l'hôte via `prepare`.
const PREPARED_RULES = new Set(["crop"]);

export class HostRoom {
  constructor({
    repo,
    transport,
    hostName,
    settings,
    rng = Math.random,
    maxId = CONFIG.maxPokemonId,
    prepare = null,
    onUpdate = () => {},
    onNotice = () => {},
  }) {
    this.repo = repo;
    this.transport = transport;
    this.rng = rng;
    this.maxId = maxId;
    this.onUpdate = onUpdate;
    this.onNotice = onNotice;
    this.game = new Game(settings, rng, maxId);
    this.prepare = prepare;
    this.game.setHostName(hostName);
    this.conn = null;
    this.queue = Promise.resolve();
    this.code = null;
  }

  /** Ouvre la salle et renvoie son code. */
  async open() {
    this.host = await this.transport.host();
    this.code = this.host.code;
    this.host.onConnection((conn) => this.#onConnection(conn));
    this.#push();
    return this.code;
  }

  /** Action du maître de salle (joueur 0). */
  send(action) {
    return this.dispatch(0, action);
  }

  dispatch(player, action) {
    return this.#enqueue(() => this.#run(player, action));
  }

  close() {
    this.conn?.close();
    this.host?.close();
  }

  // --- interne -----------------------------------------------------------
  // Les actions sont traitées une par une (le tirage est asynchrone).
  #enqueue(fn) {
    this.queue = this.queue.then(fn).catch((e) => console.error(e));
    return this.queue;
  }

  #onConnection(conn) {
    conn.onMessage((m) => this.#onMessage(conn, m));
    conn.onClose(() => this.#onClose(conn));
  }

  #onMessage(conn, m) {
    if (m?.t === "join") {
      if (this.conn && this.conn !== conn) {
        conn.send({ t: "full" });
        conn.close();
        return;
      }
      this.conn = conn;
      this.#enqueue(async () => {
        this.game.joinGuest(m.name);
        this.#push();
      });
    } else if (m?.t === "action" && conn === this.conn) {
      this.dispatch(1, m.action);
    }
  }

  #onClose(conn) {
    if (conn !== this.conn) return;
    this.conn = null;
    this.#enqueue(async () => {
      this.game.setConnected(1, false);
      this.#push();
    });
  }

  async #run(player, action) {
    try {
      this.game.apply(player, action);
      if (this.game.needsDraw) await this.#drawRound();
    } catch (e) {
      const message = e instanceof GameError ? e.message : "Erreur inattendue.";
      if (!(e instanceof GameError)) console.error(e);
      if (player === 0) this.onNotice(message);
      else this.conn?.send({ t: "error", message });
    }
    this.#push();
  }

  // Tire les starters du tour ; remplace ceux dont le chargement échoue.
  async #drawRound() {
    const g = this.game;
    try {
      const picks = [];
      const skip = new Set(g.excludedIds());
      for (let attempt = 0; picks.length < g.settings.options && attempt < 6; attempt++) {
        const ids = drawIds(g.settings, skip, g.settings.options - picks.length, this.rng, this.maxId);
        if (!ids.length) throw new Error("Plus assez de Pokémon dans les générations choisies.");
        ids.forEach((id) => skip.add(id));
        const results = await Promise.allSettled(ids.map((id) => this.repo.getPokemon(id)));
        for (const r of results) if (r.status === "fulfilled") picks.push(r.value);
      }
      if (picks.length < g.settings.options) throw new Error("Impossible de charger les Pokémon (PokéAPI injoignable ?).");
      // Préparation facultative faite par l'hôte (ex. extrait de sprite, qui
      // exige un navigateur). Seulement si une règle en a besoin ; un échec
      // retire simplement l'indice pour ce Pokémon.
      const needsExtras = this.prepare && g.settings.clueRules.some((id) => PREPARED_RULES.has(id));
      const extras = needsExtras
        ? await Promise.all(picks.map((p) => Promise.resolve(this.prepare(p, this.rng, g.settings)).catch(() => ({}))))
        : [];
      g.startRound(picks, extras);
    } catch (e) {
      g.needsDraw = false;
      g.drawError = e.message;
    }
  }

  #push() {
    this.onUpdate(this.game.view(0));
    this.conn?.send({ t: "view", view: this.game.view(1) });
  }
}

export class GuestSession {
  constructor({ transport, code, name, onView, onClose = () => {}, onNotice = () => {} }) {
    Object.assign(this, { transport, code, name, onView, onClose, onNotice });
    this.conn = null;
  }

  async join() {
    this.conn = await this.transport.connect(this.code);
    this.conn.onMessage((m) => {
      if (m.t === "view") this.onView(m.view);
      else if (m.t === "error") this.onNotice(m.message);
      else if (m.t === "full") {
        this.onNotice("Cette salle est déjà complète.");
        this.onClose("full");
      }
    });
    this.conn.onClose(() => this.onClose("closed"));
    this.conn.send({ t: "join", name: this.name });
  }

  send(action) {
    this.conn?.send({ t: "action", action });
    return Promise.resolve();
  }

  close() {
    this.conn?.close();
  }
}
