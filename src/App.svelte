<script lang="ts">
  import FolderPlus from "@lucide/svelte/icons/folder-plus";
  import Plus from "@lucide/svelte/icons/plus";
  import Trash from "@lucide/svelte/icons/trash-2";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import { ask, open } from "@tauri-apps/plugin-dialog";
  import { onMount, tick, untrack } from "svelte";
  import Cover from "./lib/Cover.svelte";
  import FullView from "./lib/FullView.svelte";
  import { intro, LOGO } from "./lib/fx.ts";
  import Grid from "./lib/Grid.svelte";
  import Home from "./lib/Home.svelte";
  import { library, NEW_PLAYLIST, plural, summary, timeAgo } from "./lib/library.svelte.ts";
  import { changePage } from "./lib/pages.ts";
  import { player } from "./lib/player.svelte.ts";
  import PlayerBar from "./lib/PlayerBar.svelte";
  import QueuePanel from "./lib/QueuePanel.svelte";
  import Search from "./lib/Search.svelte";
  import Settings from "./lib/Settings.svelte";
  import Shelf from "./lib/Shelf.svelte";
  import TagEditor from "./lib/TagEditor.svelte";
  import { toast } from "./lib/toast.svelte.ts";
  import TrackList from "./lib/TrackList.svelte";
  import TrackMenu from "./lib/TrackMenu.svelte";
  import { startTray } from "./lib/tray.svelte.ts";
  import { updater } from "./lib/update.svelte.ts";
  import Youtube from "./lib/Youtube.svelte";

  const TABS = [
    { path: "albums", label: "Albums" },
    { path: "artistes", label: "Artistes" },
    { path: "titres", label: "Titres" },
    { path: "playlists", label: "Playlists" },
    { path: "favoris", label: "Favoris" },
    { path: "historique", label: "Historique" },
  ];
  const NAV = [
    { path: "", label: "Accueil", pages: [""] },
    { path: "recherche", label: "Recherche", pages: ["recherche"] },
    { path: "albums", label: "Bibliothèque", pages: [...TABS.map((t) => t.path), "album", "artiste", "playlist"] },
    { path: "youtube", label: "YouTube", pages: ["youtube"] },
    { path: "reglages", label: "Réglages", pages: ["reglages"] },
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
  const full = $derived(page === "lecture" && !!player.current);

  let dropping = $state(false);
  let main = $state<HTMLElement>();
  let logo = $state<SVGElement>();

  $effect(() => {
    hash;
    if (main) main.scrollTop = 0;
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
  onMount(() => logo && intro(logo));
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

  function onhashchange() {
    const to = location.hash;
    changePage(hash, to, async () => {
      hash = to;
      await tick();
    });
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.ctrlKey && event.key === "f") {
      event.preventDefault();
      location.hash = "#/recherche";
      document.querySelector<HTMLInputElement>("input[type=search]")?.focus();
    } else if (event.key === "Escape" && full) {
      history.back();
    } else if (event.key === " " && !(event.target as Element).closest("input, button, a")) {
      event.preventDefault();
      player.toggle();
    }
  }
</script>

<svelte:window {onhashchange} {onkeydown} />

{#snippet importers()}
  <button class="pill" disabled={!!library.importing} onclick={() => pick(false)}><Plus size={18} />Importer des MP3</button>
  <button class="pill" disabled={!!library.importing} onclick={() => pick(true)} title="Importer un dossier" aria-label="Importer un dossier"><FolderPlus size={18} /></button>
{/snippet}

{#if full && player.current}
  <FullView track={player.current} />
{:else}
  <div class="shell">
    <aside>
      <svg bind:this={logo} class="logo" role="img" aria-label="Platine" width="140" height="20" viewBox="0 0 35 5" shape-rendering="crispEdges" fill="currentColor"><path d={LOGO} /></svg>
      <nav aria-label="Navigation">
        <ul>
          {#each NAV as { path, label, pages }}
            <li><a href="#/{path}" aria-current={pages.includes(page) ? "page" : undefined}>{label}</a></li>
          {/each}
        </ul>
      </nav>
      <QueuePanel />
      <div class="status">
        {#if library.importing}
          <small class="muted">Import : {library.importing.done} / {library.importing.total}</small>
          <progress max={library.importing.total || undefined} value={library.importing.total ? library.importing.done : undefined} aria-label="Import en cours"></progress>
        {/if}
        {#if updater.ready}
          <button class="pill primary" disabled={updater.busy} onclick={() => updater.install()}>Installer la {updater.ready}</button>
        {/if}
      </div>
    </aside>

    <main bind:this={main}>
      {#if !library.loaded}
        <!-- chargement local, quelques millisecondes : rien à afficher -->
      {:else if page === "youtube"}
        <Youtube param={param ?? ""} />
      {:else if page === "reglages"}
        <Settings />
      {:else if !library.tracks.length}
        <div class="empty">
          <div class="art"><Cover src={null} name="Platine" /></div>
          <h1>Ta bibliothèque est vide</h1>
          <p>Glisse tes MP3 ou un dossier ici. Platine en garde une copie, tes fichiers d'origine ne bougent pas.</p>
          <div class="actions">{@render importers()}</div>
        </div>
      {:else if page === "recherche"}
        <Search />
      {:else if TABS.some((tab) => tab.path === page)}
        <div class="bar">
          <nav class="choices tabs" aria-label="Bibliothèque">
            {#each TABS as { path, label }}<a href="#/{path}" aria-current={page === path ? "page" : undefined}>{label}</a>{/each}
          </nav>
          <div class="actions">
            {#if page === "playlists"}<button class="pill" onclick={() => library.createPlaylist()}><Plus size={18} />Nouvelle playlist</button>
            {:else}{@render importers()}{/if}
          </div>
        </div>
        {#if page === "albums"}
          <Shelf />
        {:else if page === "artistes"}
          <Grid groups={library.artists} kind="artiste" />
        {:else if page === "titres"}
          <TrackList tracks={library.tracks} />
        {:else if page === "playlists"}
          {#if library.playlistGroups.length}<Grid groups={library.playlistGroups} kind="playlist" />{:else}<p>Aucune playlist. Un clic droit sur un titre permet aussi d'en créer une.</p>{/if}
        {:else if page === "favoris"}
          {#if library.favorites.length}<TrackList tracks={library.favorites} />{:else}<p>Aucun favori. Le cœur, à droite de chaque titre, l'ajoute ici.</p>{/if}
        {:else if library.history.length}
          <TrackList tracks={library.history} note={(t) => `${timeAgo(t.lastPlayedAt!)}, ${plural(t.playCount, "écoute")}`} />
        {:else}<p>Un titre apparaît ici après 30 secondes d'écoute.</p>{/if}
      {:else if group}
        <div class="record">
          <section>
            <div data-hero><Cover src={group.cover} name={group.name} /></div>
            {#if playlist}
              {#key playlist.id}
                <input
                  class="name" value={playlist.name} maxlength="100" aria-label="Nom de la playlist" spellcheck="false"
                  onchange={(e) => rename(e.currentTarget)} onkeydown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  {@attach (input) => { if (untrack(() => playlist?.name) === NEW_PLAYLIST) { input.focus(); input.select(); } }}
                />
              {/key}
            {:else}<h1>{group.name}</h1>{/if}
            <p>{#if page === "album"}{group.subtitle}<br />{/if}{summary(group.tracks)}</p>
            <div class="actions">
              <button class="pill primary" disabled={!group.tracks.length} onclick={() => player.play(group.tracks, 0)}>Lire</button>
              <button class="pill" disabled={!group.tracks.length} onclick={() => player.playShuffled(group.tracks)}>Aléatoire</button>
              {#if playlist}<button class="pill" onclick={erasePlaylist} title="Supprimer la playlist" aria-label="Supprimer la playlist"><Trash size={18} /></button>{/if}
            </div>
          </section>
          <section>
            {#if group.tracks.length}<TrackList tracks={group.tracks} numbered={page === "album"} {playlist} />
            {:else}<p>Playlist vide. Un clic droit sur un titre permet de l'ajouter ici.</p>{/if}
          </section>
        </div>
      {:else}
        <Home />
      {/if}
    </main>
  </div>
{/if}

<PlayerBar {full} />
<TrackMenu />
<TagEditor />

{#if dropping}<div class="drop">Dépose pour importer</div>{/if}
<div class={["toast", { shown: toast.message }]} role="status">{toast.message}</div>

<style>
  .shell { display: grid; grid-template-columns: 248px minmax(0, 1fr); height: 100%; }

  aside { display: flex; flex-direction: column; min-width: 0; padding: 32px 16px 108px 24px; overflow: hidden; }
  .logo { flex: none; display: block; }
  aside nav { flex: none; margin: 24px 0 0 -12px; }
  aside nav a { display: flex; align-items: center; height: 40px; padding: 0 12px; border-radius: var(--radius); }
  aside nav a[aria-current] { background: var(--raised); font-weight: 700; }
  .status { flex: none; display: grid; gap: 6px; margin-top: auto; padding-top: 12px; }
  .status:empty { display: none; }

  main { min-width: 0; background: var(--bg); overflow-y: auto; padding: 32px 32px 116px 16px; }
  main > p, .record p { color: var(--soft); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 32px; margin-top: -10px; padding-bottom: 12px; }
  .tabs { gap: 0 24px; font-size: 16px; font-weight: 700; }
  .actions { display: flex; gap: 10px; }
  .bar .pill { height: 40px; padding: 0 14px; font-size: 13px; }

  .record { display: grid; grid-template-columns: minmax(220px, 380px) minmax(0, 1.4fr); gap: 40px; }
  .record h1, .record .name { margin-top: 18px; }
  .record p { margin-top: 6px; line-height: 1.5; }
  .record .actions { flex-wrap: wrap; padding-top: 18px; }
  .name { width: 100%; padding: 0; border: 0; border-radius: 4px; background: none; font-size: 28px; line-height: 1.2; font-weight: 700; text-overflow: ellipsis; }
  .name:hover { color: var(--accent-soft); }

  .empty { display: grid; justify-items: start; align-content: center; gap: 12px; height: 100%; }
  .empty .art { width: 200px; }
  .empty p { max-width: 56ch; }

  .drop { position: fixed; inset: 12px; z-index: 3; display: grid; place-items: center; font-size: 24px; font-weight: 700; border: 2px dashed var(--accent); background: rgb(20 20 19 / 0.88); pointer-events: none; }
  .toast { position: fixed; left: 50%; bottom: 108px; z-index: 3; translate: -50% 12px; max-width: 70vw; padding: 12px 18px; border-radius: var(--radius); background: var(--text); color: var(--bg); opacity: 0; pointer-events: none; transition: opacity 0.15s, translate 0.15s; }
  .toast.shown { opacity: 1; translate: -50% 0; }
</style>
