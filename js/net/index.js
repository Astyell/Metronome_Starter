import { broadcastTransport } from "./transport-broadcast.js";
import { peerTransport } from "./transport-peer.js";

export const TRANSPORTS = { peer: peerTransport, broadcast: broadcastTransport };

export function getTransport(id) {
  return TRANSPORTS[id] ?? peerTransport;
}
