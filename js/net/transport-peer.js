// =====================================================================
// Transport « en ligne » : WebRTC via PeerJS.
//
// Le navigateur de l'hôte réserve un identifiant sur le serveur de
// signalisation PeerJS (gratuit, public par défaut), l'invité s'y connecte
// avec le code de salle, puis les deux navigateurs communiquent DIRECTEMENT
// (les données du jeu ne passent pas par un serveur). Aucun backend à
// héberger : compatible GitHub Pages.
//
// Limites à connaître : sans serveur TURN, certains réseaux très
// restrictifs (entreprise, certains partages 4G) peuvent empêcher la
// connexion directe. Voir README pour héberger son propre serveur.
// =====================================================================

import { CONFIG } from "../config.js";
import { randomCode } from "../util.js";
import { createConn } from "./conn.js";

const PREFIX = "metronome-starter-"; // évite les collisions sur le serveur public

function loadPeerJs() {
  if (globalThis.Peer) return Promise.resolve(globalThis.Peer);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = CONFIG.peerScriptUrl;
    script.onload = () =>
      globalThis.Peer ? resolve(globalThis.Peer) : reject(new Error("PeerJS introuvable après chargement."));
    script.onerror = () => reject(new Error("Impossible de charger PeerJS (CDN bloqué ?)."));
    document.head.append(script);
  });
}

function openPeer(Peer, id) {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, CONFIG.peerOptions) : new Peer(CONFIG.peerOptions);
    peer.on("open", () => resolve(peer));
    peer.on("error", reject);
  });
}

function wrap(dataConnection, onDispose) {
  const conn = createConn(
    (message) => dataConnection.send(message),
    () => { dataConnection.close(); onDispose?.(); },
  );
  dataConnection.on("data", (message) => conn._emit(message));
  dataConnection.on("close", () => { conn._closed(); onDispose?.(); });
  dataConnection.on("error", () => { conn._closed(); onDispose?.(); });
  return conn;
}

export const peerTransport = {
  id: "peer",
  label: "En ligne (WebRTC)",

  async host() {
    const Peer = await loadPeerJs();
    let peer = null;
    let code = "";
    for (let attempt = 0; attempt < 6 && !peer; attempt++) {
      code = randomCode(5);
      try {
        peer = await openPeer(Peer, PREFIX + code);
      } catch (err) {
        if (err.type !== "unavailable-id") throw err; // code déjà pris : on en retire un autre
      }
    }
    if (!peer) throw new Error("Impossible de réserver un code de salle. Réessaie.");

    // Si on perd le serveur de signalisation, les joueurs déjà connectés restent
    // connectés ; on se reconnecte pour pouvoir accepter un retour de l'invité.
    peer.on("disconnected", () => { if (!peer.destroyed) peer.reconnect(); });

    let onConnection = () => {};
    peer.on("connection", (dc) => {
      const conn = wrap(dc);
      dc.on("open", () => onConnection(conn));
    });

    return {
      code,
      onConnection: (cb) => { onConnection = cb; },
      close: () => peer.destroy(),
    };
  },

  async connect(code) {
    const Peer = await loadPeerJs();
    const peer = await openPeer(Peer, null);
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        peer.destroy();
        reject(err);
      };
      const timer = setTimeout(
        () => fail(new Error("Connexion impossible (le réseau bloque peut-être le P2P).")),
        15000,
      );
      peer.on("error", (e) => fail(e.type === "peer-unavailable" ? new Error("Salle introuvable.") : e));

      const dc = peer.connect(PREFIX + code, { reliable: true });
      dc.on("error", fail);
      dc.on("open", () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(wrap(dc, () => peer.destroy()));
      });
    });
  },
};
