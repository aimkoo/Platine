<script lang="ts">
  import Download from "@lucide/svelte/icons/download";
  import Play from "@lucide/svelte/icons/play";
  import Search from "@lucide/svelte/icons/search";
  import X from "@lucide/svelte/icons/x";
  import { onMount, untrack } from "svelte";
  import { absorb, shock } from "./fx.ts";
  import { albumKey, formatTime, library, plural } from "./library.svelte.ts";
  import { coverUrl } from "./pixels.ts";
  import { player } from "./player.svelte.ts";
  import { albumLink, isBusy, isLink, linkTo, youtube, type Album, type Job, type Video } from "./youtube.svelte.ts";
  import YoutubeAlbum from "./YoutubeAlbum.svelte";

  /** Page demandée : vide pour les titres, « albums », ou l'identifiant d'un album. */
  let { param }: { param: string } = $props();
  const forAlbums = $derived(param === "albums");

  const megabytes = (bytes: number) => Math.round(bytes / 1e6);
  const short = new Intl.NumberFormat("fr", { notation: "compact" });

  // Des lignes pleines ; le reste attend derrière un bouton.
  let width = $state(0);
  const columns = $derived(Math.max(1, Math.floor((width + 16) / 226)));
  const first = $derived(Math.ceil(12 / columns) * columns);
  let expanded = $state.raw<unknown[]>([]);
  const visible = (key: unknown, list: Video[], count: number) => (expanded.includes(key) ? list : list.slice(0, count));
  const videos = $derived(youtube.found?.videos ?? []);
  const shown = $derived(visible(youtube.found, videos, first));
  /** Suggestions, une rangée par origine. Une vidéo ne paraît qu'une fois. */
  const shelves = $derived.by(() => {
    const seen = new Set(youtube.searching ? [] : videos.map(({ id }) => id));
    return [youtube.searching ? null : youtube.similar, ...youtube.shelves]
      .filter((shelf) => shelf !== null)
      .map(({ title, videos }) => ({ title, videos: videos?.filter(({ id }) => !seen.has(id) && seen.add(id)) }))
      .filter(({ videos }) => !videos || videos.length);
  });
  const jobs = $derived(new Map(youtube.jobs.map((job) => [job.url, job])));
  const owned = $derived(new Map(library.tracks.map((track) => [track.youtubeId, track])));
  // Une vidéo affichée montre elle-même sa progression.
  /** « Voir plus » garde à l'écran les albums déjà trouvés. */
  const hunting = $derived(!!youtube.seeking && youtube.seeking !== youtube.albums?.query);
  const others = $derived.by(() => {
    const links = new Set(
      forAlbums ? (hunting ? [] : (youtube.albums?.list ?? []).map(({ id }) => albumLink(id)))
      : [...(youtube.searching ? [] : shown), ...shelves.flatMap(({ title, videos }) => visible(title, videos ?? [], columns * 2))].map(linkTo),
    );
    return youtube.jobs.filter((job) => !links.has(job.url));
  });

  onMount(async () => {
    await youtube.load();
    youtube.welcome();
    youtube.explore();
  });

  const find = (text: string) => (forAlbums ? youtube.searchAlbums(text) : youtube.search(text));

  // Changer d'onglet reprend la recherche de l'autre.
  $effect(() => {
    if (param && !forAlbums) return;
    untrack(() => {
      const { asked, albums, seeking, found, searching } = youtube;
      const done = forAlbums ? [albums?.query, seeking] : [found?.query, searching];
      if (asked && !done.includes(asked)) find(asked);
    });
  });

  /** L'album dans la bibliothèque, même incomplet. */
  const shelved = $derived(new Map(library.albums.map((group) => [group.key, group])));
  const mine = ({ title, artist }: Album) => shelved.get(albumKey({ album: title, albumArtist: artist }));

  /** Un album fini file dans la bibliothèque, en pixels. */
  function stored(cover: HTMLElement, album: Album) {
    let before = untrack(() => jobs.get(albumLink(album.id))?.state);
    $effect(() => {
      const state = jobs.get(albumLink(album.id))?.state;
      const [group, shelf] = [mine(album), document.querySelector('aside a[href="#/albums"]')];
      if (before === "running" && state === "done" && group && shelf) absorb(cover, coverUrl(group.cover, group.name), shelf);
      before = state;
    });
  }

  // Liste d'idées sous le champ : flèches pour choisir, Entrée pour chercher, Échap pour fermer.
  let open = $state(false);
  let at = $state(-1);
  const ideas = $derived(open ? youtube.ideas : []);

  function onkeydown(event: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!ideas.length || (!step && event.key !== "Escape")) return;
    event.preventDefault();
    if (step) at = ((at + 1 + step + ideas.length + 1) % (ideas.length + 1)) - 1;
    else open = false;
  }

  /** Une vidéo qui entre dans la bibliothèque y file, en pixels. */
  function arrive(thumb: HTMLElement, id: string) {
    let known = untrack(() => owned.has(id));
    $effect(() => {
      const track = owned.get(id);
      const shelf = document.querySelector('aside a[href="#/albums"]');
      if (track && !known && shelf) absorb(thumb, coverUrl(track.cover, track.title), shelf);
      known = !!track;
    });
  }

  const progress = ({ percent, detail }: Job) => (percent > 0 && percent < 100 ? `${Math.round(percent)} %` : detail);

  function onsubmit(event: SubmitEvent) {
    event.preventDefault();
    const text = ideas[at] ?? youtube.query.trim();
    if (!text) return;
    open = false;
    if (!isLink(text)) return find(text);
    youtube.add(text);
    youtube.query = "";
  }
</script>

{#if param && !forAlbums}
  <YoutubeAlbum id={param} />
{:else}
{#if youtube.ready}
  <nav class="choices kinds" aria-label="Que chercher">
    <a href="#/youtube" aria-current={forAlbums ? undefined : "page"}>Titres</a>
    <a href="#/youtube/albums" aria-current={forAlbums ? "page" : undefined}>Albums</a>
  </nav>
  <form class="prompt" {onsubmit} onfocusout={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) open = false; }}>
    <b aria-hidden="true">&gt;</b>
    <input type="search" bind:value={youtube.query} placeholder={forAlbums ? "album ou artiste" : "titre, artiste, ou lien YouTube"} aria-label="Chercher sur YouTube, ou coller un lien" autocomplete="off" spellcheck="false" {@attach (input) => input.focus()}
      role="combobox" aria-expanded={ideas.length > 0} aria-controls="ideas" aria-autocomplete="list" aria-activedescendant={at < 0 ? undefined : `idea-${at}`}
      oninput={() => { open = true; at = -1; youtube.suggest(youtube.query); }} {onkeydown} />
    <button class="go" disabled={!youtube.query.trim()}>{isLink(youtube.query) ? "Télécharger" : "Chercher"}</button>
    <div class="ideas" id="ideas" role="listbox" aria-label="Suggestions" hidden={!ideas.length}>
      {#each ideas as idea, i (idea)}
        {const typed = $derived(idea.startsWith(youtube.query.trim().toLowerCase()) ? youtube.query.trim().length : 0)}
        <button type="button" role="option" id="idea-{i}" aria-selected={i === at} tabindex="-1" onpointerdown={(e) => e.preventDefault()} onclick={() => { open = false; find(idea); }}>
          <Search size={16} /><span class="clip"><span class="muted">{idea.slice(0, typed)}</span><b>{idea.slice(typed)}</b></span>
        </button>
      {/each}
    </div>
  </form>
{:else if youtube.ready === false}
  <h1>Importer depuis YouTube</h1>
  <div class="setup">
    <p>Avant la première recherche, Platine télécharge 145 Mo d'outils libres : yt-dlp, ffmpeg et QuickJS. Ils viennent de GitHub et leur empreinte est vérifiée.</p>
    {#if youtube.installing}
      {const { done, total } = $derived(youtube.installing)}
      <progress max={total} value={done} aria-label="Installation des outils"></progress>
      <p class="muted">{done >= total ? "Vérification…" : `${megabytes(done)} / ${megabytes(total)} Mo`}</p>
    {:else}
      <button class="pill primary" onclick={async () => { await youtube.install(); youtube.welcome(); youtube.explore(); }}><Download size={18} />Installer les outils</button>
    {/if}
  </div>
{/if}
<p class="muted note">YouTube interdit le téléchargement sans autorisation. Réserve-le à tes vidéos, aux contenus libres ou à ceux dont tu as l'accord.</p>

<ul class="jobs">
  {#each others as job (job)}
    <li>
      <div>
        <p class="clip name">{job.title}</p>
        <p class={["detail", { failed: job.state === "failed" }]}>{job.detail}</p>
        {#if job.state === "running"}
          <progress max="100" value={job.percent > 0 && job.percent < 100 ? job.percent : undefined} aria-label="Progression"></progress>
        {/if}
      </div>
      <button class="icon" onclick={() => youtube.cancel(job)} aria-label={job.state === "running" ? `Annuler : ${job.title}` : `Retirer de la liste : ${job.title}`}><X size={18} /></button>
    </li>
  {/each}
</ul>

{#snippet waiting(count: number, seed: string)}
  <div class="grid" aria-hidden="true">
    {#each { length: count }, i}<div class="waiting" style:animation-delay="{i * 90}ms"><img src={coverUrl(null, seed + i)} alt="" /></div>{/each}
  </div>
{/snippet}

{#snippet cards(list: Video[])}
  <ul class="grid">
    {#each list as video, i (video.id)}
      {const job = $derived(jobs.get(linkTo(video)))}
      {const busy = $derived(!!job && isBusy(job))}
      {const track = $derived(owned.get(video.id))}
      {const act = (event: MouseEvent) => {
        if (busy) youtube.cancel(job!);
        else if (track) player.play([track], 0);
        else {
          shock(event.currentTarget as Element);
          youtube.add(linkTo(video), video.title);
        }
      }}
      {const label = $derived(`${busy ? "Annuler" : track ? "Lire" : "Télécharger"} : ${video.title}`)}
      <li class="fresh" style:transition-delay="{i * 20}ms">
        <button class="thumb" {@attach (node) => arrive(node, video.id)} onclick={act} tabindex="-1" title={label} aria-hidden="true">
          <img src="https://i.ytimg.com/vi/{video.id}/mqdefault.jpg" alt="" loading="lazy" draggable="false" />
          {#if busy}
            <span class="over"><b>{progress(job!)}</b></span>
            <span class="fill" style:width="{job!.percent}%"></span>
          {:else}
            <span class="over hover">{#if track}<Play size={28} fill="currentColor" />{:else}<Download size={28} />{/if}</span>
            <time>{formatTime(video.duration)}</time>
          {/if}
        </button>
        <div class="about">
          <div>
            <p class="title">{video.title}</p>
            {#if job?.state === "failed"}<small class="failed">{job.detail}</small>
            {:else if track}<small class="mine">Dans ta bibliothèque</small>
            {:else}<small class="muted clip">{[video.channel, video.view_count && `${short.format(video.view_count)} vues`].filter(Boolean).join(", ")}</small>{/if}
          </div>
          <button class="icon" onclick={act} aria-label={label}>
            {#if busy}<X size={20} />{:else if track}<Play size={20} fill="currentColor" />{:else}<Download size={20} />{/if}
          </button>
        </div>
      </li>
    {/each}
  </ul>
{/snippet}

{#snippet row(key: unknown, list: Video[], count: number)}
  {const some = $derived(visible(key, list, count))}
  {@render cards(some)}
  {#if some.length < list.length}<button class="pill more" onclick={() => (expanded = [...expanded, key])}>Voir {list.length - some.length} autres vidéos</button>{/if}
{/snippet}

{#snippet records(list: Album[])}
  <ul class="grid albums">
    {#each list as album, i (album.id)}
      {const job = $derived(jobs.get(albumLink(album.id)))}
      {const busy = $derived(!!job && isBusy(job))}
      {const group = $derived(mine(album))}
      {const label = $derived(`${busy ? "Annuler" : group ? "Lire" : "Télécharger"} : ${album.title}`)}
      <li class="fresh" style:transition-delay="{i * 20}ms">
        <a href="#/youtube/{album.id}" title={album.title}>
          <img class="cover" src={album.cover} alt="" loading="lazy" draggable="false" {@attach (node) => stored(node, album)} />
          <b class="title">{album.title}</b>
        </a>
        <div class="about">
          <div>
            <small class="muted clip">{[album.artist, album.year].filter(Boolean).join(", ")}</small>
            {#if job && busy}<small class="mine clip">{progress(job)}</small>
            {:else if job?.state === "failed"}<small class="failed">{job.detail}</small>
            {:else if group}<small class="mine">Dans ta bibliothèque</small>
            {:else if album.tracks.length < album.total}<small class="muted">{album.tracks.length} sur {plural(album.total, "titre")}</small>
            {:else if album.kind === "EP"}<small class="muted">EP</small>{/if}
          </div>
          <button
            class="icon" title={label} aria-label={label}
            onclick={(e) => {
              if (job && busy) youtube.cancel(job);
              else if (group) player.play(group.tracks, 0);
              else { shock(e.currentTarget); youtube.addAlbum(album); }
            }}
          >{#if busy}<X size={20} />{:else if group}<Play size={20} fill="currentColor" />{:else}<Download size={20} />{/if}</button>
        </div>
      </li>
    {/each}
  </ul>
{/snippet}

{#if forAlbums}
<section aria-live="polite" aria-busy={!!youtube.seeking}>
  {#if hunting}
    <h2>Recherche d'albums pour « {youtube.seeking} »…</h2>
    <div class="grid albums" aria-hidden="true">
      {#each { length: 10 }, i}<div class="waiting" style:animation-delay="{i * 90}ms"><img src={coverUrl(null, youtube.seeking + i)} alt="" /></div>{/each}
    </div>
  {:else if youtube.albums}
    {const { query, list, paid, left } = $derived(youtube.albums)}
    <h2>{list.length ? `Albums pour « ${query} »` : `Aucun album gratuit pour « ${query} »`}</h2>
    {#if paid}<p class="muted paid">Sans titre gratuit, donc masqué : {plural(paid, "album")}.</p>{/if}
    {@render records(list.filter(({ kind }) => kind !== "Single"))}
    {const singles = $derived(list.filter(({ kind }) => kind === "Single"))}
    {#if singles.length}<h2 class="singles">Singles</h2>{@render records(singles)}{/if}
    {#if left}<button class="pill more" disabled={!!youtube.seeking} onclick={() => youtube.searchAlbums(query, true)}>{youtube.seeking ? "Recherche…" : "Voir plus d'albums"}</button>{/if}
  {/if}
</section>
{:else}
<section aria-live="polite" aria-busy={!!youtube.searching} bind:clientWidth={width}>
  {#if youtube.searching}
    <h2>Recherche de « {youtube.searching} »…</h2>
    {@render waiting(first, youtube.searching)}
  {:else if youtube.found}
    <h2>{videos.length ? `Vidéos pour « ${youtube.found.query} »` : `Rien sur YouTube pour « ${youtube.found.query} »`}</h2>
    {@render row(youtube.found, videos, first)}
  {/if}
</section>

{#each shelves as { title, videos } (title)}
  <section class="similar" aria-live="polite" aria-busy={!videos}>
    <h2>{title}</h2>
    {#if videos}{@render row(title, videos, columns * 2)}{:else}{@render waiting(columns * 2, title)}{/if}
  </section>
{/each}
{/if}
{/if}

<style>
  .paid { margin: -6px 0 16px; }
  .singles { margin-top: 36px; }
  .kinds { gap: 0 24px; margin-top: -10px; padding-bottom: 12px; font-size: 16px; font-weight: 700; }
  .grid.albums { grid-template-columns: repeat(auto-fill, minmax(156px, 1fr)); }
  .albums .cover, .albums .waiting img { aspect-ratio: 1; }
  .albums a { display: block; }
  .albums .title { padding-top: 8px; }
  .albums .about { padding-top: 3px; }
  .albums .about .icon { margin-top: -13px; }
  form { position: relative; }
  .ideas {
    position: absolute; inset: calc(100% + 6px) -1px auto; z-index: 2; padding: 6px; border: 1px solid var(--edge); border-radius: 12px;
    background: var(--raised); box-shadow: 0 8px 24px rgb(0 0 0 / 0.35); font-size: 14px;
  }
  .ideas button { display: flex; align-items: center; gap: 12px; width: 100%; height: 38px; padding: 0 10px; border-radius: 6px; }
  .ideas button > :global(svg) { flex: none; color: var(--dim); }
  .ideas button:hover, .ideas [aria-selected="true"] { background: #3d3d3a; color: var(--text); }
  .ideas span { white-space: pre; }
  .ideas b { color: inherit; }
  .more { margin-top: 22px; }
  .similar { margin-top: 36px; }
  .go { align-self: stretch; margin: 3px 0; padding: 0 22px; border-radius: 6px; background: var(--accent); color: var(--bg); font-size: 14px; font-weight: 700; }
  .go:hover:enabled { background: var(--accent-soft); color: var(--bg); }
  .setup { display: grid; justify-items: start; gap: 14px; margin-top: 18px; max-width: 70ch; }
  .note { max-width: 80ch; margin: 12px 0 24px; font-size: 12px; }
  progress { max-width: 420px; }

  .jobs li { display: flex; align-items: center; gap: 16px; padding: 12px 0; border-top: 1px solid var(--raised); }
  .jobs li div { flex: 1; min-width: 0; }
  .jobs progress { margin-top: 8px; }
  .jobs:not(:empty) { margin-bottom: 24px; }
  .name { font-weight: 700; }
  .detail { font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
  .failed, .mine { color: var(--accent-soft); }

  h2 { margin-bottom: 14px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 24px 16px; }
  .grid img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; background: var(--raised); }
  .waiting img { image-rendering: pixelated; }
  .waiting { animation: wait 1.1s ease-in-out infinite alternate; opacity: 0.12; }
  @keyframes wait { to { opacity: 0.5; } }

  .thumb { position: relative; display: block; width: 100%; overflow: hidden; transition: transform 0.4s cubic-bezier(0.2, 1.6, 0.4, 1); }
  .thumb:hover { transform: perspective(700px) rotateX(5deg) rotateY(-7deg) scale(1.03); }
  .thumb time { position: absolute; right: 6px; bottom: 6px; padding: 1px 6px; background: rgb(20 20 19 / 0.88); font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .over { position: absolute; inset: 0; display: grid; place-items: center; padding: 0 12px; background: rgb(20 20 19 / 0.72); color: var(--text); text-align: center; }
  .hover { opacity: 0; transition: opacity 0.15s; }
  .thumb:hover .hover { opacity: 1; }
  .fill { position: absolute; left: 0; bottom: 0; height: 4px; background: var(--accent); transition: width 0.2s; }
  .about { display: flex; gap: 6px; padding-top: 8px; }
  .about > div { flex: 1; display: grid; align-content: start; gap: 3px; min-width: 0; }
  .title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; font-weight: 700; line-height: 18px; overflow-wrap: anywhere; }
  .about .icon { margin: -6px -8px 0 0; }
</style>
