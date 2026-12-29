# Platine

Lecteur de musique personnel : tes MP3, ta bibliothèque, sur ton PC. Tauri 2, Rust, SQLite, Svelte 5.

## Commandes

| But | Commande |
|---|---|
| Installer les dépendances | `npm install` |
| Lancer en développement | `npm run tauri dev` |
| Compiler l'exécutable | `npm run tauri build -- --no-bundle` |
| Tests de la file d'attente | `npm test` |
| Vérifier les types | `npm run check` |
| Tests du cœur Rust | `cargo test --lib` (dans `src-tauri`) |

Prérequis : Rust 1.94+, Node 24, Visual Studio avec les outils C++.

## Importer depuis YouTube

Page *YouTube* : coller le lien d'une vidéo ou d'une playlist. L'audio devient un MP3 (environ 190 kbit/s) avec pochette, titre et artiste, puis rejoint la bibliothèque. Une vidéo déjà importée n'est pas retéléchargée.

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

- Le numéro est `0.3.<compteur du workflow>`. Pour passer en 0.4, changer `version` dans `src-tauri/tauri.conf.json`.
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
- `src-tauri/src/youtube.rs` : outils, téléchargement et conversion YouTube. PC seulement.
- `src-tauri/src/lib.rs` : les commandes que l'interface peut appeler.
- `src-tauri/src/schema.sql` : schéma de la base. Une fois publié, il ne change plus : ajouter une étape à `MIGRATIONS`, dans `library.rs`.
- `src/lib/queue.ts` : file d'attente, aléatoire, répétition. Fonctions pures.
- `src/lib/player.svelte.ts` : lecture audio.
- `src/lib/youtube.svelte.ts` : file des imports YouTube.
- `src/lib/update.svelte.ts` : recherche et installation des mises à jour.
- `scripts/release.mjs` et `.github/workflows/release.yml` : publication.

Données : `%APPDATA%\io.platine.player` (`library.db`, `music/`, `covers/`).
