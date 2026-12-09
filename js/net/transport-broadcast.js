// =====================================================================
// Transport « onglets » : BroadcastChannel, entre onglets d'un MÊME
// navigateur. Aucun réseau : sert aux tests, aux démonstrations et à une
// partie à deux sur le même ordinateur.
//
// Interface commune à tous les transports :
//   await transport.host()        → { code, onConnection(cb(conn)), close() }
//   await transport.connect(code) → conn   (voir conn.js)
// =====================================================================

import { randomCode } from "../util.js";
import { createConn } from "./conn.js";

const channelName = (code) => `metronome-starter:${code}`;
const uid = () => Math.random().toString(36).slice(2, 10);

export const broadcastTransport = {
  id: "broadcast",
  label: "Même navigateur (onglets)",

  async host() {
    const code = randomCode(5);
    const ch = new BroadcastChannel(channelName(code));
    const guests = new Map();
    let onConnection = () => {};

    ch.onmessage = ({ data }) => {
      if (data.to !== "host") return;
      if (data.kind === "hello") {
        const id = data.from;
        const conn = createConn(
          (payload) => ch.postMessage({ to: id, from: "host", kind: "data", payload }),
          () => ch.postMessage({ to: id, from: "host", kind: "bye" }),
        );
        guests.set(id, conn);
        ch.postMessage({ to: id, from: "host", kind: "welcome" });
        onConnection(conn);
      } else if (data.kind === "data") {
        guests.get(data.from)?._emit(data.payload);
      } else if (data.kind === "bye") {
        guests.get(data.from)?._closed();
        guests.delete(data.from);
      }
    };

    return {
      code,
      onConnection: (cb) => { onConnection = cb; },
      close() {
        for (const conn of guests.values()) conn.close();
        ch.close();
      },
    };
  },

  connect(code) {
    return new Promise((resolve, reject) => {
      const id = uid();
      const ch = new BroadcastChannel(channelName(code));
      let conn = null;
      const timer = setTimeout(() => {
        ch.close();
        reject(new Error("Salle introuvable (ouverte dans ce même navigateur ?)."));
      }, 2500);

      ch.onmessage = ({ data }) => {
        if (data.to !== id) return;
        if (data.kind === "welcome" && !conn) {
          clearTimeout(timer);
          conn = createConn(
            (payload) => ch.postMessage({ to: "host", from: id, kind: "data", payload }),
            () => { ch.postMessage({ to: "host", from: id, kind: "bye" }); ch.close(); },
          );
          resolve(conn);
        } else if (data.kind === "data") {
          conn?._emit(data.payload);
        } else if (data.kind === "bye") {
          conn?._closed();
          ch.close();
        }
      };
      ch.postMessage({ to: "host", from: id, kind: "hello" });
    });
  },
};
