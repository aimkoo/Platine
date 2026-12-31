# Platine

Lecteur de musique personnel : tes MP3, ta bibliothèque, sur ton PC. Tauri 2, Rust, SQLite, Svelte 5.

## Commandes

| But | Commande |
|---|---|
| Installer les dépendances | `npm install` |
| Lancer en développement | `npm run tauri dev` |
| Compiler l'exécutable | `npm run tauri build -- --no-bundle` |
| Tests de la file, du son, du mix et des trajectoires | `npm test` |
| Vérifier les types | `npm run check` |
| Tests du cœur Rust | `cargo test --lib` (dans `src-tauri`) |

Prérequis : Rust 1.94+, Node 24, Visual Studio avec les outils C++.

## Au quotidien

- **Playlists** : clic droit sur un titre, ou son bouton « … ». Dans une playlist, la poignée d'un titre le déplace à la souris ou avec les flèches du clavier.
- **Historique** : un titre y entre après 30 secondes d'écoute, ou la moitié s'il est court.
- **Tags** : les corrections vont dans la base et dans la copie du fichier. Le fichier d'origine n'est jamais modifié.
- **Fermer la fenêtre** pendant la lecture la cache près de l'horloge, et la musique continue. Sans lecture, l'app se ferme. Pour quitter dans tous les cas : clic droit sur l'icône, *Quitter*.
- **Touches média** du clavier : lecture, pause, suivant et précédent, même fenêtre cachée.
- **Recherche** : `Ctrl+F`, puis un titre, un artiste ou un album. Quatre commandes : `/hasard`, `/jamais`, `/souvent`, `/oubliés`.
- **Mix sans fin** (page *Accueil*) : une file qui se remplit seule, en favorisant les favoris, les titres souvent écoutés et ceux oubliés depuis longtemps.
- **Animations** : pochettes aspirées en spirale puis reformées par une explosion, onde de points au changement de page, cœur qui bat, vidéo téléchargée qui file dans la bibliothèque. En plein écran, une nappe de points, des étoiles et des anneaux suivent les basses. La carte graphique les dessine à part : l'app reste fluide pendant ce temps. Elles s'arrêtent si les effets d'animation de Windows sont désactivés (*Paramètres > Accessibilité > Effets visuels*).
- **Réglages** : fondu enchaîné jusqu'à 12 s, volume égal d'un titre à l'autre (−14 LUFS), égaliseur à dix bandes, minuterie.
- **Alléger les MP3** (page *Réglages*, coupé au départ) : convertit en Opus 160 kbit/s les MP3 de plus de 220 kbit/s, un par un, en arrière-plan. Un MP3 à 320 kbit/s perd la moitié de son poids. Le bruit ajouté reste au niveau d'un MP3 VBR V2. La copie de Platine est remplacée pour de bon, le fichier d'origine n'est jamais touché. Un MP3 plus léger ou abîmé reste tel quel.

Le volume et la forme d'onde de chaque titre sont mesurés une seule fois, en arrière-plan, après l'import.

## Chercher et télécharger depuis YouTube

Page *YouTube*, un seul champ :

- un titre ou un artiste affiche 24 vidéos avec miniature, durée, chaîne et nombre de vues. Un clic sur une miniature la télécharge, un autre annule. Une fois dans la bibliothèque, elle se lit au clic. Les directs sont écartés ;
- le lien d'une vidéo ou d'une playlist la télécharge.

L'onglet *Albums* cherche les albums officiels de YouTube Music : pochette, artiste et année. Un clic sur la pochette ouvre la liste des titres, à télécharger un par un ou d'un coup. Les titres arrivent dans *Bibliothèque > Albums* sous un même album, numérotés, avec la pochette de l'album. Un titre déjà téléchargé par ailleurs n'est pas repris.

La liste croise deux sources de YouTube Music : la recherche d'albums, et la page de l'artiste, qui donne sa vraie discographie. Les albums passent avant les singles, rangés à part. Un album réservé aux abonnés de YouTube Music Premium est écarté s'il n'a aucun titre gratuit ; sinon, seuls ses clips officiels gratuits sont proposés, avec leur nombre (« 3 sur 23 titres »). Douze albums sont vérifiés à la fois, le reste avec *Voir plus d'albums* : YouTube bloque un moment une connexion qui pose trop de questions.

Deux sortes de suggestions :

- **pendant la saisie**, les idées de la barre de recherche de YouTube. Flèches pour choisir, Entrée pour chercher. Elles apparaissent aussi sous la page *Recherche*. Le texte tapé part donc chez Google au fur et à mesure, une fois les outils YouTube installés ;
- **sous les résultats**, quatre rangées, sans deux fois la même vidéo.

Les quatre rangées :

- « Dans le même style » : le mix que YouTube tire de la première vidéo, ou d'une des deux suivantes si elle n'en a pas. Un seul titre par artiste, et aucun de l'artiste cherché : ses titres sont déjà dans les résultats. Avant toute recherche, il part des derniers titres écoutés qui viennent de YouTube ;
- « Parce que tu écoutes souvent… » : l'artiste le plus écouté de la bibliothèque, autre que celui du dernier titre ;
- « D'après tes favoris » : trois favoris tirés au sort, ou trois titres de la bibliothèque s'il n'y en a pas ;
- « En ce moment en France » : le classement quotidien des clips tenu par YouTube.

Les trois dernières sont cherchées une fois par lancement, pas à chaque recherche.

La recherche passe par yt-dlp, sans compte ni clé YouTube, et prend environ 3 secondes. La piste Opus de YouTube (environ 130 kbit/s) est gardée telle quelle, sans nouvelle compression, avec pochette, titre et artiste. Une vidéo déjà importée n'est pas retéléchargée.

**YouTube interdit le téléchargement sans autorisation.** À réserver à ses propres vidéos, aux contenus libres ou à ceux dont on a l'accord.

Au premier usage, l'app télécharge 145 Mo d'outils depuis GitHub, dans `%LOCALAPPDATA%\io.platine.player\tools` :

| Outil | Version | Vérification |
|---|---|---|
| yt-dlp | la dernière, contrôlée à chaque import car YouTube change souvent | empreinte publiée avec la version |
| ffmpeg | 9.1, figée | empreinte écrite dans le code |
| QuickJS | 0.19.0, figée | empreinte écrite dans le code |

Si Node est installé, yt-dlp l'utilise à la place de QuickJS : environ 6 s par vidéo au lieu de 15 à 25 s.

## Publier une version

`git push` sur `main`, c'est tout. GitHub compile, signe et publie la version. Les apps installées la trouvent au démarrage, puis toutes les 6 heures, et la téléchargent. Elle s'installe au clic sur « Installer la … », ou à la fermeture de l'app.

- Le numéro est `0.5.<compteur du workflow>`. Pour passer en 0.6, changer `version` dans `src-tauri/tauri.conf.json`.
- Un push qui ne touche que des fichiers `.md` ne publie rien.
- Un test qui échoue bloque la publication.

### À faire une seule fois

1. Créer un dépôt GitHub **public** et vide. L'app lit les versions sans compte : un dépôt privé les lui cacherait.
2. Dans le dépôt : *Settings > Secrets and variables > Actions > New repository secret*. Nom : `TAURI_SIGNING_PRIVATE_KEY`. Valeur : tout le contenu de `%USERPROFILE%\.tauri\platine.key`.
3. Pousser le code. Le premier installateur apparaît dans *Releases* après quelques minutes.
4. Installer `Platine_…_x64-setup.exe`. Les versions suivantes arrivent seules.

**Garder une copie de `platine.key` en lieu sûr.** Sans elle, les apps déjà installées refuseront toute nouvelle version. Celui qui l'obtient peut leur faire installer ce qu'il veut : ne jamais la publier.

## Où est quoi

- `src-tauri/src/library.rs` : base, import, recherche, suppression. Sans lien avec Tauri.
- `src-tauri/src/youtube.rs` : outils, recherche et téléchargement YouTube. PC seulement.
- `src-tauri/src/opus.rs` : conversion et lecture de l'Opus par ffmpeg. PC seulement.
- `src-tauri/src/measure.rs` : volume perçu, crête et forme d'onde d'un titre.
- `src-tauri/src/lib.rs` : les commandes que l'interface peut appeler.
- `src-tauri/src/schema.sql` et `schema-0.4.sql` : schéma de la base. Une fois publiés, ils ne changent plus : ajouter une étape à `MIGRATIONS`, dans `library.rs`.
- `src-tauri/installateur.nsh` : remplace ou désinstalle Platine même si Windows garde `platine.exe` verrouillé après un blocage.
- `src/lib/queue.ts` : file d'attente, aléatoire, répétition. Fonctions pures.
- `src/lib/player.svelte.ts` : lecture audio, fondu, égaliseur, minuterie, mix, touches média, historique.
- `src/lib/deck.ts` : une platine. Il y en a deux, pour le fondu.
- `src/lib/sound.ts` et `mix.ts` : calculs du son et choix des titres du mix. Fonctions pures.
- `src/lib/pixels.ts` : pochettes en pixels des titres sans image.
- `src/lib/fx.ts` : effets à lancer depuis la page. `fx.worker.ts` les dessine hors du fil de la page, avec les programmes de carte graphique de `shaders.ts`.
- `src/lib/pages.ts` : passage d'une page à l'autre.
- `src/lib/Stage.svelte` et `FullView.svelte` : grande pochette du titre en cours, et plein écran.
- `src/lib/Shelf.svelte`, `Search.svelte` et `Settings.svelte` : étagère d'albums, recherche, réglages.
- `src/lib/tray.svelte.ts` : icône près de l'horloge et fermeture de la fenêtre.
- `src/lib/TrackMenu.svelte` et `TagEditor.svelte` : menu d'un titre et éditeur de tags.
- `src/lib/Youtube.svelte` et `youtube.svelte.ts` : recherche YouTube et file des téléchargements.
- `src/lib/update.svelte.ts` : recherche et installation des mises à jour.
- `scripts/release.mjs` et `.github/workflows/release.yml` : publication.

Données : `%APPDATA%\io.platine.player` (`library.db`, `music/`, `covers/`).

Le décodage MP3 pour la mesure du volume utilise [Symphonia](https://github.com/pdeljanov/Symphonia), sous licence MPL-2.0. Police : JetBrains Mono, sous licence OFL.
