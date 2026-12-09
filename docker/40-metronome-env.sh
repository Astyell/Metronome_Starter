#!/bin/sh
# Exécuté au démarrage du conteneur nginx (dossier /docker-entrypoint.d).
# Génère env.js à partir des variables d'environnement :
#   PEER_HOST        serveur de signalisation PeerJS perso (sinon : serveur public)
#   PEER_PORT        (défaut 9000)   PEER_PATH (défaut /)   PEER_SECURE (défaut false)
#   PEER_SCRIPT_URL  URL du script PeerJS (ex. /vendor/peerjs.min.js pour fonctionner hors-ligne)
# L'API PokéAPI passe toujours par le proxy-cache nginx (/pokeapi/).
OUT="${ENV_FILE:-/usr/share/nginx/html/env.js}"

EXTRA=""
if [ -n "$PEER_HOST" ]; then
  EXTRA="$EXTRA, peerOptions: { host: \"$PEER_HOST\", port: ${PEER_PORT:-9000}, path: \"${PEER_PATH:-/}\", secure: ${PEER_SECURE:-false} }"
fi
if [ -n "$PEER_SCRIPT_URL" ]; then
  EXTRA="$EXTRA, peerScriptUrl: \"$PEER_SCRIPT_URL\""
fi

printf 'window.__ENV = { apiBase: "/pokeapi"%s };\n' "$EXTRA" > "$OUT"
echo "env.js généré : $(cat "$OUT")"
