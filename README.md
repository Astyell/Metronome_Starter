# Pokémon Métronome

Un site simple pour préparer un **starter à l'aveugle à deux joueurs** : l'un voit les vrais starters, l'autre ne reçoit que des indices (et peut-être des mensonges). Le combat se déroule ailleurs : ce site ne gère que la préparation des équipes.

100 % HTML / CSS / JS (modules ES, aucun build, aucune dépendance), données de la [PokéAPI](https://pokeapi.co) avec cache, hébergeable sur **GitHub Pages**, ou en local avec **Docker**.

## Le jeu

1. Le **maître de salle** crée une salle et choisit les règles : quels **indices** seront donnés (numéro de Pokédex, types, poids, taille, total des stats, couleur, génération, groupe œuf, forme, première / dernière attaque apprise, talent, cri, extrait de sprite, ou un seul indice tiré au hasard à chaque tour), si le **mensonge** est autorisé, et les **générations** de Pokémon utilisées.
2. Il partage le code (ou le lien) ; le deuxième joueur rejoint.
3. Un joueur est **tiré au sort** pour commencer. À chaque tour :
   - le **« voyant »** voit **3 vrais starters**, proposés à l'autre joueur ;
   - le **« choisisseur »** ne voit que les **indices** choisis par la salle, et choisit un starter, qui **rejoint son équipe** ;
   - si le mensonge est autorisé, le voyant peut **modifier une seule donnée** d'un starter avant d'envoyer les indices ;
   - après le choix, tout est révélé (y compris le mensonge, le cas échéant).
4. Les rôles s'inversent à chaque tour, jusqu'à **6 Pokémon chacun** (12 tours). Chaque joueur peut ensuite copier son équipe au **format Showdown** (noms d'espèces, une par bloc).

> **Hypothèse d'interprétation à confirmer** : le Pokémon choisi rejoint l'équipe de celui qui *choisit* (pas celle du voyant), et les rôles alternent à chaque tour. Si ton idée est différente, tout est concentré dans `js/game/game.js`.

## Lancer en local

Les modules ES exigent `http://` (pas `file://`). Avec Node ≥ 20 :

```bash
npm start            # http://localhost:8080
```

Pour essayer seul, ouvre **deux onglets** avec le mode « Même navigateur » :
`http://localhost:8080/?transport=broadcast` (le mode par défaut « En ligne » utilise WebRTC).

## Héberger sur GitHub Pages

1. Crée un dépôt GitHub et pousse ce dossier sur la branche `main`.
2. Dans **Settings → Pages**, choisis **Source : GitHub Actions**.
3. Le workflow `.github/workflows/pages.yml` lance les tests, génère le snapshot de la PokéAPI, puis déploie. Le site est disponible sur `https://<ton-compte>.github.io/<dépôt>/`.

Aucun serveur n'est nécessaire : les joueurs se connectent **directement entre navigateurs** (voir « Réseau »).

## Docker (local ou serveur perso)

```bash
docker compose up --build        # http://localhost:8080
```

L'image nginx sert le site **et** fait office de **proxy-cache vers la PokéAPI** (`/pokeapi/`, cache disque de 30 jours conservé dans un volume) : même sans snapshot, la PokéAPI n'est contactée qu'une fois par Pokémon, tous joueurs confondus.

Pour jouer **sans dépendre du serveur de signalisation public** (par exemple sur un réseau local) :

```bash
# 1. place peerjs.min.js dans ./vendor/ (voir « Réseau »)
# 2. PEER_HOST = adresse que les NAVIGATEURS des joueurs peuvent atteindre
PEER_HOST=192.168.1.20 PEER_SCRIPT_URL=/vendor/peerjs.min.js \
  docker compose --profile lan up --build
```

> Ces options Docker (proxy nginx, serveur PeerJS local) n'ont pas pu être testées dans l'environnement où le projet a été écrit : le script qui génère `env.js` l'a été, pas l'image elle-même. Si quelque chose coince, `docker compose logs` indique la ligne de `nginx.conf` ou de l'entrypoint en cause.

## Les indices en détail

| Règle | Donnée | Mensonge possible |
|---|---|---|
| Numéro, types, poids, taille, stats, couleur, génération | valeurs de la PokéAPI | nombre / liste |
| Groupe œuf | 1 ou 2 groupes (libellés FR codés en dur) | autre groupe |
| Forme | **forme corporelle du Pokédex** (`shape`) : quadrupède, ailes, humanoïde… | autre forme |
| 1re / dernière attaque apprise | plus bas / plus haut niveau de la liste « par niveau » du jeu le plus récent où le Pokémon apprend des attaques (niveau 0 ignoré) | texte libre (1 à 40 caractères) |
| Talent | un des vrais talents ; **le voyant choisit lequel montrer** (menu déroulant, ce n'est pas un mensonge) | texte libre |
| Cri | bouton « Écouter » (fichiers `.ogg` du dépôt PokéAPI/cries) | le cri d'un autre Pokémon (on donne son n° de Pokédex) |
| Extrait de sprite | petit morceau (28 à 40 % de la largeur) de l'illustration officielle, recadré et envoyé en JPEG ~5 Ko | **non** (un mensonge visuel n'aurait pas de sens) |

Options anti-répétition (salon) :
- **Ne jamais proposer deux fois le même Pokémon** : les 36 starters de la partie sont tous différents (la partie refuse de démarrer si les générations cochées n'en contiennent pas assez).
- **Ne pas retomber sur la même règle** (en mode « un indice au hasard ») : toutes les règles cochées passent avant qu'une revienne.

Limites connues :
- « Forme » est interprété comme la forme corporelle du Pokédex (pas les formes régionales ni les méga-évolutions). Les libellés français sont approximatifs.
- Le **cri** est chargé depuis une URL qui contient le numéro du Pokémon : un joueur averti qui ouvre les outils du navigateur peut y lire le numéro réel. Le **talent** et l'**extrait** n'ont pas ce défaut. Le format `.ogg` peut ne pas être lu par certains navigateurs (Safari ancien) : un message l'indique alors.
- L'extrait de sprite est calculé dans le navigateur de l'**hôte** (canvas) ; si l'image ne se charge pas, la règle est ignorée pour ce tour.
- Les noms français des talents et des attaques demandent des requêtes supplémentaires (une par nom, mémorisées) : le snapshot est plus lourd (~3000 requêtes). Sans nom français, le nom anglais est affiché.

## Données et cache (PokéAPI)

Pour chaque Pokémon, `js/data/repository.js` cherche dans cet ordre :

1. **Cache navigateur** (mémoire + IndexedDB, 30 jours) ;
2. **Snapshot statique** `./data/pokemon/<id>.json`, généré par `node scripts/fetch-data.mjs` (tous les Pokémon, en français) : **zéro requête vers la PokéAPI** pour les joueurs ;
3. **PokéAPI** via un client « poli » (`js/data/pokeapi.js`) : 4 requêtes simultanées max, délai minimum entre requêtes, dédoublonnage, réessais avec *backoff*, respect de `Retry-After`, et **pause globale** sur un `429`.

Seuls les 3 Pokémon du tour sont chargés, jamais toute la liste. Le pied de page affiche les compteurs réseau / cache / snapshot.

Générer le snapshot à la main (reprise automatique si interrompu) :

```bash
node scripts/fetch-data.mjs                 # tous les Pokémon (~3000 requêtes, quelques minutes)
node scripts/fetch-data.mjs --limit 151     # génération I seulement
```

Le dossier `data/` est ignoré par git : le workflow le régénère à chaque déploiement (avec cache GitHub pour ne redemander que ce qui manque). Retire `data/` du `.gitignore` si tu préfères le versionner.

## Réseau (salles P2P)

- **Hôte = autorité.** Le navigateur du maître de salle détient la partie, tire les Pokémon et envoie à chaque joueur **sa vue filtrée** : le joueur qui choisit ne reçoit **jamais** l'identité des starters avant la révélation (ni même l'information qu'une donnée a été modifiée) ; ce comportement est couvert par des tests.
- **Transport « En ligne »** : WebRTC via [PeerJS](https://peerjs.com). Le code de salle réserve un identifiant sur le serveur de signalisation public de PeerJS ; ensuite, les données passent directement d'un navigateur à l'autre.
- **Transport « Même navigateur »** : `BroadcastChannel`, pour les tests et pour jouer à deux sur un même ordinateur.
- Le transport est une interface minuscule (`host()` / `connect(code)`, voir `js/net/`) : en ajouter un (par exemple un serveur WebSocket) ne touche ni au jeu ni à l'interface.

**Limites à connaître**

- Sans serveur TURN, un réseau très restrictif (entreprise, certains partages 4G) peut empêcher la connexion directe.
- Le serveur public PeerJS est gratuit et sans garantie. Pour s'en passer : serveur local (`--profile lan` ci-dessus) ou `peerOptions` dans `env.js`.
- Le script PeerJS est chargé depuis jsDelivr (version figée `1.5.4`). Pour ne dépendre d'aucun CDN, télécharge `peerjs.min.js` dans `vendor/` et mets `peerScriptUrl: "./vendor/peerjs.min.js"` dans `env.js`.
- Si le **maître de salle** ferme sa page, la partie est perdue (l'état vit dans son navigateur). Un **invité** qui se déconnecte peut revenir avec le même code et retrouve sa place.
- Le transport « En ligne » n'a pas pu être testé contre le vrai serveur PeerJS dans l'environnement de développement (pas d'accès Internet) ; la logique de salle, elle, est testée de bout en bout via le transport « onglets » (qui partage la même interface).

## Ajouter une règle d'indice

Tout est dans `js/game/clues.js`. Une règle est un objet qui décrit les **données** montrées pour un Pokémon ; le salon, la partie et le **mensonge** la prennent en charge automatiquement.

Exemple : « nombre de lettres du nom » (3 étapes).

```js
// 1. définir la règle
const nameLength = {
  id: "nameLength",
  name: "Longueur du nom",
  description: "Le nombre de lettres du nom anglais.",
  items: (p) => [
    { key: "nameLength", label: "Lettres du nom", kind: "number", value: p.name.length, min: 1, integer: true },
  ],
};

// 2. l'ajouter au registre
export const CLUE_RULES = [dex, types, weight, height, bst, color, generation, nameLength];
```

3. C'est tout : la case apparaît dans le salon. Une donnée est `kind: "number"` (avec `min`, `unit`, `integer`…), `"choice"` (avec `choices: [{ value, label }]`), `"text"` (texte libre), `"audio"` ou `"image"`. `lieable: false` interdit le mensonge ; `alternatives: [...]` laisse le voyant choisir quelle vraie valeur montrer. `items(pokemon, extras)` reçoit aussi les données préparées par l'hôte (cas de l'extrait de sprite). Si `items()` renvoie `[]` pour un Pokémon, la règle est ignorée pour le tour.

Autres réglages simples : `teamSize` (1 à 6) et `options` (nombre de starters par tour) dans `DEFAULT_SETTINGS` (`js/game/game.js`). Pour une nouvelle règle de **déroulement** (ex. plusieurs mensonges), c'est la méthode `apply()` de `Game`.

## Architecture

```
index.html, css/, env.js         interface et surcharges d'environnement
js/app.js                        interface : affiche la « vue » reçue, envoie des actions
js/game/clues.js                 règles d'indices (extensible)
js/game/export.js                export Showdown (pur)
js/ui/crop.js                    extrait de sprite (canvas, hôte uniquement)
js/game/game.js                  partie = machine d'états pure (testable, sans réseau ni DOM)
js/net/room.js                   salle : HostRoom (autorité) et GuestSession
js/net/transport-*.js            PeerJS (WebRTC) et BroadcastChannel
js/data/                         cache, client PokéAPI poli, repository, normalisation
scripts/fetch-data.mjs           snapshot de la PokéAPI
scripts/serve.mjs                petit serveur statique (npm start)
tests/                           node --test : jeu, salle réseau, données
Dockerfile, nginx.conf, docker/  image nginx + proxy-cache PokéAPI
.github/workflows/pages.yml      déploiement GitHub Pages
```

Phases d'une partie : `lobby → [drawing → examine → choose → reveal] × 12 → finished`.

## Tests

```bash
npm test      # 61 tests : règles, partie complète, confidentialité, salle réseau, client HTTP, cache, snapshot
```

## Pistes pour la suite

Plus d'indices (habitat, forme d'Évolution, talents…), historique des tours, équipes exportées au format d'une plateforme de combat précise, spectateurs, ou un serveur WebSocket si tu veux des salles plus robustes que le P2P.
