// Une « connexion » entre deux joueurs, indépendante du transport :
//   conn.send(msg) · conn.onMessage(cb) · conn.onClose(cb) · conn.close()
// Les messages reçus avant l'enregistrement du premier onMessage sont mis
// en attente, pour ne jamais en perdre.

export function createConn(sendRaw, closeRaw) {
  const messageHandlers = [];
  const closeHandlers = [];
  const backlog = [];
  let closed = false;

  return {
    get closed() { return closed; },
    send(message) { if (!closed) sendRaw(message); },
    onMessage(cb) {
      messageHandlers.push(cb);
      backlog.splice(0).forEach(cb);
    },
    onClose(cb) {
      closeHandlers.push(cb);
      if (closed) cb();
    },
    close() {
      if (closed) return;
      closed = true;
      try { closeRaw?.(); } catch { /* déjà fermé */ }
      closeHandlers.forEach((h) => h());
    },
    // --- utilisés par les transports ---
    _emit(message) {
      if (messageHandlers.length) messageHandlers.forEach((h) => h(message));
      else backlog.push(message);
    },
    _closed() {
      if (closed) return;
      closed = true;
      closeHandlers.forEach((h) => h());
    },
  };
}
