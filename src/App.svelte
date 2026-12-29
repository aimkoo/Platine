<script lang="ts">
  import DiscAlbum from "@lucide/svelte/icons/disc-album";
  import Download from "@lucide/svelte/icons/download";
  import FolderPlus from "@lucide/svelte/icons/folder-plus";
  import Heart from "@lucide/svelte/icons/heart";
  import History from "@lucide/svelte/icons/history";
  import House from "@lucide/svelte/icons/house";
  import ListMusic from "@lucide/svelte/icons/list-music";
  import MicVocal from "@lucide/svelte/icons/mic-vocal";
  import Music from "@lucide/svelte/icons/music";
  import CircleArrowUp from "@lucide/svelte/icons/circle-arrow-up";
  import Play from "@lucide/svelte/icons/play";
  import Plus from "@lucide/svelte/icons/plus";
  import Search from "@lucide/svelte/icons/search";
  import Shuffle from "@lucide/svelte/icons/shuffle";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import Trash from "@lucide/svelte/icons/trash-2";
  import { ask, open } from "@tauri-apps/plugin-dialog";
  import { onMount, untrack } from "svelte";
  import Cover from "./lib/Cover.svelte";
  import Grid from "./lib/Grid.svelte";
  import Home from "./lib/Home.svelte";
  import { library, NEW_PLAYLIST, plural, timeAgo, type Track } from "./lib/library.svelte.ts";
  import { player } from "./lib/player.svelte.ts";
  import PlayerBar from "./lib/PlayerBar.svelte";
  import QueuePanel from "./lib/QueuePanel.svelte";
  import TagEditor from "./lib/TagEditor.svelte";
  import { notify, toast } from "./lib/toast.svelte.ts";
  import TrackList from "./lib/TrackList.svelte";
  import TrackMenu from "./lib/TrackMenu.svelte";
  import { startTray } from "./lib/tray.svelte.ts";
  import { updater } from "./lib/update.svelte.ts";
  import Youtube from "./lib/Youtube.svelte";

  const NAV = [
    { path: "", label: "Accueil", icon: House },
    { path: "titres", label: "Titres", icon: Music },
    { path: "albums", label: "Albums", icon: DiscAlbum },
    { path: "artistes", label: "Artistes", icon: MicVocal },
    { path: "favoris", label: "Favoris", icon: Heart },
    { path: "playlists", label: "Playlists", icon: ListMusic },
    { path: "historique", label: "Historique", icon: History },
    { path: "youtube", label: "YouTube", icon: Download },
  ];

  // Le hash sert de routeur : l'historique et les boutons de souris « précédent / suivant » marchent sans code.
  let hash = $state(location.hash);
  const [page, param] = $derived(hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent));
  const group = $derived(
    page === "album" ? library.albums.find((g) => g.key === param)
    : page === "artiste" ? library.artists.find((g) => g.key === param)
    : page === "playlist" ? library.playlistGroups.find((g) => g.key === param)
    : undefined,
  );

  const playlist = $derived(page === "playlist" ? library.playlists.find((p) => String(p.id) === param) : undefined);

  let query = $state("");
  let results = $state.raw<Track[]>([]);
  let queueOpen = $state(false);
  let dropping = $state(false);
  let main: HTMLElement;

  $effect(() => {
    const asked = query;
    library.tracks; // un import ou une suppression relance la recherche
    if (!asked.trim()) return void (results = []);
    library.search(asked).then(
      (found) => asked === query && (results = found),
      (e) => notify(`Recherche impossible : ${e}`),
    );
  });

  $effect(() => {
    hash;
    main.scrollTop = 0;
  });

  onMount(() => {
    library.load();
    const unlisten = getCurrentWebview().onDragDropEvent(({ payload }) => {
      dropping = payload.type === "enter" || payload.type === "over";
      if (payload.type === "drop") library.importPaths(payload.paths);
    });
    return () => void unlisten.then((stop) => stop());
  });

  // Pas un $effect : il suivrait `busy`, que la vérification modifie, et la relancerait sans fin.
  onMount(() => updater.start());
  onMount(startTray);

  async function pick(directory: boolean) {
    const paths = await open({
      multiple: true,
      directory,
      filters: directory ? undefined : [{ name: "Musique MP3", extensions: ["mp3"] }],
    });
    if (paths) library.importPaths(paths);
  }

  function rename(input: HTMLInputElement) {
    if (!playlist) return;
    const name = input.value.trim();
    if (name) library.savePlaylist({ ...playlist, name });
    else input.value = playlist.name;
  }

  async function erasePlaylist() {
    if (!playlist) return;
    const { id, name } = playlist;
    const sure = await ask(`« ${name} » sera supprimée. Ses titres restent dans ta bibliothèque.`, {
      title: "Supprimer cette playlist ?",
      kind: "warning",
      okLabel: "Supprimer",
      cancelLabel: "Annuler",
    });
    if (!sure) return;
    await library.deletePlaylist(id);
    location.hash = "#/playlists";
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.ctrlKey && event.key === "f") {
      event.preventDefault();
      document.querySelector<HTMLInputElement>("input[type=search]")?.focus();
    } else if (event.key === " " && !(event.target as Element).closest("input, button, a")) {
      event.preventDefault();
      player.toggle();
    }
  }
</script>

<svelte:window onhashchange={() => { hash = location.hash; query = ""; }} {onkeydown} />

<div class="shell">
  <nav aria-label="Navigation">
    <p class="brand"><span></span>Platine</p>
    <ul>
      {#each NAV as { path, label, icon: Icon }}
        <li><a href="#/{path}" onclick={() => (query = "")} aria-current={!query && page === path ? "page" : undefined}><Icon size={20} />{label}</a></li>
      {/each}
    </ul>
    <div class="import">
      <div class="pick">
        <button class="pill" disabled={!!library.importing} onclick={() => pick(false)}><Plus size={18} />Importer des MP3</button>
        <button class="pill" disabled={!!library.importing} onclick={() => pick(true)} title="Importer un dossier" aria-label="Importer un dossier"><FolderPlus size={18} /></button>
      </div>
      {#if library.importing}
        <progress max={library.importing.total || undefined} value={library.importing.total ? library.importing.done : undefined} aria-label="Import en cours"></progress>
        <small class="muted">{library.importing.done} / {library.importing.total}</small>
      {/if}
      {#if updater.ready}
        <button class="pill primary" disabled={updater.busy} onclick={() => updater.install()}><CircleArrowUp size={18} />Installer la {updater.ready}</button>
      {:else}
        <button class="version" disabled={updater.busy} title="Rechercher une mise à jour" onclick={() => updater.check(true)}>Version {updater.current}</button>
      {/if}
    </div>
  </nav>

  <header>
    <label><Search size={18} /><input type="search" placeholder="Titre, artiste ou album" aria-label="Rechercher" bind:value={query} /></label>
  </header>

  <main bind:this={main}>
    {#if !library.loaded}
      <!-- chargement local, quelques millisecondes : rien à afficher -->
    {:else if page === "youtube" && !query.trim()}
      <Youtube />
    {:else if !library.tracks.length}
      <div class="empty">
        <h1>Ta bibliothèque est vide</h1>
        <p class="muted">Glisse tes MP3 ou un dossier ici. Platine en garde une copie, tes fichiers d'origine ne bougent pas.</p>
        <button class="pill primary" disabled={!!library.importing} onclick={() => pick(true)}><FolderPlus size={18} />Importer un dossier</button>
      </div>
    {:else if query.trim()}
      <h1>Résultats</h1>
      {#if results.length}<TrackList tracks={results} />{:else}<p class="muted">Aucun titre pour « {query.trim()} ».</p>{/if}
    {:else if page === "titres"}
      <h1>Titres <span class="count">{library.tracks.length}</span></h1>
      <TrackList tracks={library.tracks} />
    {:else if page === "albums"}
      <h1>Albums <span class="count">{library.albums.length}</span></h1>
      <Grid groups={library.albums} kind="album" />
    {:else if page === "artistes"}
      <h1>Artistes <span class="count">{library.artists.length}</span></h1>
      <Grid groups={library.artists} kind="artiste" />
    {:else if page === "favoris"}
      <h1>Favoris <span class="count">{library.favorites.length}</span></h1>
      {#if library.favorites.length}<TrackList tracks={library.favorites} />{:else}<p class="muted">Le cœur d'un titre l'ajoute ici.</p>{/if}
    {:else if page === "historique"}
      <h1>Historique</h1>
      {#if library.history.length}
        <TrackList tracks={library.history} note={(t) => `${timeAgo(t.lastPlayedAt!)} · ${plural(t.playCount, "écoute")}`} />
      {:else}<p class="muted">Un titre apparaît ici après 30 secondes d'écoute.</p>{/if}
    {:else if page === "playlists"}
      <div class="heading">
        <h1>Playlists <span class="count">{library.playlists.length}</span></h1>
        <button class="pill primary" onclick={() => library.createPlaylist()}><Plus size={18} />Nouvelle playlist</button>
      </div>
      <Grid groups={library.playlistGroups} kind="playlist" />
    {:else if group}
      <div class="group">
        <div class="art"><Cover src={group.cover} name={group.name} round={page === "artiste"} /></div>
        <div>
          {#if playlist}
            {#key playlist.id}
              <input
                class="name" value={playlist.name} maxlength="100" aria-label="Nom de la playlist" spellcheck="false"
                onchange={(e) => rename(e.currentTarget)} onkeydown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                {@attach (input) => { if (untrack(() => playlist?.name) === NEW_PLAYLIST) { input.focus(); input.select(); } }}
              />
            {/key}
          {:else}<h1>{group.name}</h1>{/if}
          <p class="muted">{group.subtitle}</p>
          <button class="pill primary" disabled={!group.tracks.length} onclick={() => player.play(group.tracks, 0)}><Play size={18} fill="currentColor" />Lire</button>
          <button class="pill" disabled={!group.tracks.length} onclick={() => player.playShuffled(group.tracks)}><Shuffle size={18} />Mélanger</button>
          {#if playlist}<button class="pill" onclick={erasePlaylist} title="Supprimer la playlist" aria-label="Supprimer la playlist"><Trash size={18} /></button>{/if}
        </div>
      </div>
      <TrackList tracks={group.tracks} numbered={page === "album"} {playlist} />
      {#if !group.tracks.length}<p class="muted">Playlist vide. Un clic droit sur un titre permet de l'ajouter ici.</p>{/if}
    {:else}
      <Home />
    {/if}
  </main>

  {#if queueOpen}<QueuePanel />{/if}
  <PlayerBar bind:queueOpen />
</div>

<TrackMenu />
<TagEditor />

{#if dropping}<div class="drop">Dépose pour importer</div>{/if}
<div class={["toast", { shown: toast.message }]} role="status">{toast.message}</div>

<style>
  .shell { display: grid; height: 100%; grid: "nav header queue" 72px "nav main queue" minmax(0, 1fr) "player player player" 96px / 236px minmax(0, 1fr) auto; }

  nav { grid-area: nav; display: flex; flex-direction: column; padding: 24px 12px 16px; background: var(--surface); }
  .brand { display: flex; align-items: center; gap: 10px; padding: 0 12px; margin-bottom: 28px; font-size: 20px; font-weight: 800; letter-spacing: -0.03em; }
  .brand span { width: 24px; height: 24px; border-radius: 50%; background: radial-gradient(circle, var(--bg) 0 3px, var(--text) 3.5px 6px, var(--accent) 6.5px); }
  nav ul { flex: 0 1 auto; min-height: 0; margin-bottom: 12px; overflow-y: auto; }
  nav a { display: flex; align-items: center; gap: 14px; height: 42px; padding: 0 12px; border-radius: var(--radius); font-weight: 600; color: var(--muted); }
  nav a:hover { color: var(--text); }
  nav a[aria-current] { color: var(--text); background: var(--raised); }
  .import { display: grid; gap: 8px; margin-top: auto; }
  .import .pill { gap: 6px; padding: 0 12px; font-size: 13px; white-space: nowrap; }
  .pick { display: flex; gap: 8px; }
  .pick .pill:first-child { flex: 1; }
  @media (max-height: 640px) {
    nav { padding-top: 16px; }
    .brand { margin-bottom: 14px; }
    nav a { height: 38px; }
  }
  .version { justify-self: start; padding: 4px 14px; border-radius: var(--radius); font-size: 12px; color: var(--muted); }
  .version:hover { color: var(--text); }
  progress { width: 100%; height: 4px; accent-color: var(--accent); }

  header { grid-area: header; display: flex; align-items: center; padding: 0 32px; }
  label { display: flex; align-items: center; gap: 10px; width: min(420px, 100%); height: 42px; padding: 0 14px; border-radius: 21px; background: var(--surface); color: var(--muted); }
  label:focus-within { outline: 2px solid var(--accent-soft); }
  header input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; font: inherit; color: var(--text); }
  header input::placeholder { color: var(--muted); }
  header input::-webkit-search-cancel-button { filter: grayscale(1) brightness(1.6); }

  main { grid-area: main; overflow-y: auto; padding: 12px 32px 40px; }
  main > h1 { margin-bottom: 20px; }
  .heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; }
  .count { font-weight: 500; font-size: 20px; letter-spacing: 0; color: var(--muted); }
  .group { display: flex; align-items: flex-end; gap: 28px; margin-bottom: 28px; }
  .group .art { width: 192px; flex: none; }
  .group > div:last-child { flex: 1; min-width: 0; }
  .name {
    width: 100%; margin-left: -8px; padding: 0 8px; border: 0; border-radius: var(--radius); background: none; color: inherit;
    font: 800 34px/1.3 "Inter Variable", system-ui, sans-serif; letter-spacing: -0.03em; text-overflow: ellipsis;
  }
  .name:hover, .name:focus { background: var(--surface); }
  .group p { margin: 8px 0 20px; font-size: 16px; }
  .group .pill + .pill { margin-left: 8px; }
  .empty { display: grid; place-content: center; justify-items: center; gap: 14px; height: 100%; text-align: center; }
  .empty p { max-width: 44ch; font-size: 16px; margin-bottom: 8px; }

  .drop { position: fixed; inset: 12px; display: grid; place-items: center; font-size: 28px; font-weight: 700; border-radius: 16px; border: 2px dashed var(--accent-soft); background: rgb(15 13 19 / 0.88); pointer-events: none; }
  .toast { position: fixed; left: 50%; bottom: 112px; translate: -50% 12px; max-width: 70vw; padding: 12px 18px; border-radius: 12px; background: var(--text); color: #141216; font-weight: 550; opacity: 0; pointer-events: none; transition: opacity 0.15s, translate 0.15s; }
  .toast.shown { opacity: 1; translate: -50% 0; }
</style>
