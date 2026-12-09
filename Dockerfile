FROM nginx:1.27-alpine

# nginx sert le site statique ET fait office de proxy-cache vers la PokéAPI
# (/pokeapi/ → https://pokeapi.co/api/v2/), avec un cache disque de 30 jours.
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY . /usr/share/nginx/html/

# Au démarrage, génère env.js depuis les variables d'environnement
# (le navigateur passe par le proxy local plutôt que par pokeapi.co).
RUN mv /usr/share/nginx/html/docker/40-metronome-env.sh /docker-entrypoint.d/40-metronome-env.sh \
 && chmod +x /docker-entrypoint.d/40-metronome-env.sh \
 && rm -rf /usr/share/nginx/html/docker /usr/share/nginx/html/nginx.conf

EXPOSE 80
