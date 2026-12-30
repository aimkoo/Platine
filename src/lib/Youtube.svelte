<script lang="ts">
  import Download from "@lucide/svelte/icons/download";
  import Play from "@lucide/svelte/icons/play";
  import Search from "@lucide/svelte/icons/search";
  import X from "@lucide/svelte/icons/x";
  import { onMount, untrack } from "svelte";
  import { absorb, shock } from "./fx.ts";
  import { formatTime, library } from "./library.svelte.ts";
  import { coverUrl } from "./pixels.ts";
  import { player } from "./player.svelte.ts";
  import { isLink, linkTo, youtube, type Job, type Video } from "./youtube.svelte.ts";

  const megabytes = (bytes: number) => Math.round(bytes / 1e6);
  const short = new Intl.NumberFormat("fr", { notation: "compact" });

  /** Le reste attend derrière un bouton : les musiques du même style viennent juste après. */
  const FIRST = 12;
  let expanded = $state.raw<object | null>(null);
  const videos = $derived(youtube.found?.videos ?? []);
  const shown = $derived(expanded === youtube.found ? videos : videos.slice(0, FIRST));
  const jobs = $derived(new Map(youtube.jobs.map((job) => [job.url, job])));
  const owned = $derived(new Map(library.tracks.map((track) => [track.youtubeId, track])));
  // Une vidéo affichée montre elle-même sa progression.
  const others = $derived.by(() => {
    const visible = new Set(youtube.searching ? [] : [...shown, ...(youtube.similar?.videos ?? [])].map(linkTo));
    return youtube.jobs.filter((job) => !visible.has(job.url));
  });

  onMount(async () => {
    await youtube.load();
    youtube.welcome();
  });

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
    if (!isLink(text)) return youtube.search(text);
    youtube.add(text);
    youtube.query = "";
  }
</script>

{#if youtube.ready}
  <form class="prompt" {onsubmit} onfocusout={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) open = false; }}>
    <b aria-hidden="true">&gt;</b>
    <input type="search" bind:value={youtube.query} placeholder="titre, artiste, ou lien YouTube" aria-label="Chercher sur YouTube, ou coller un lien" autocomplete="off" spellcheck="false" {@attach (input) => input.focus()}
      role="combobox" aria-expanded={ideas.length > 0} aria-controls="ideas" aria-autocomplete="list" aria-activedescendant={at < 0 ? undefined : `idea-${at}`}
      oninput={() => { open = true; at = -1; youtube.suggest(youtube.query); }} {onkeydown} />
    <button class="go" disabled={!youtube.query.trim()}>{isLink(youtube.query) ? "Télécharger" : "Chercher"}</button>
    <div class="ideas" id="ideas" role="listbox" aria-label="Suggestions" hidden={!ideas.length}>
      {#each ideas as idea, i (idea)}
        {const typed = $derived(idea.startsWith(youtube.query.trim().toLowerCase()) ? youtube.query.trim().length : 0)}
        <button type="button" role="option" id="idea-{i}" aria-selected={i === at} tabindex="-1" onpointerdown={(e) => e.preventDefault()} onclick={() => { open = false; youtube.search(idea); }}>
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
      <button class="pill primary" onclick={async () => { await youtube.install(); youtube.welcome(); }}><Download size={18} />Installer les outils</button>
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
      {const busy = $derived(job?.state === "waiting" || job?.state === "running")}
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

<section aria-live="polite" aria-busy={!!youtube.searching}>
  {#if youtube.searching}
    <h2>Recherche de « {youtube.searching} »…</h2>
    {@render waiting(FIRST, youtube.searching)}
  {:else if youtube.found}
    <h2>{videos.length ? `Vidéos pour « ${youtube.found.query} »` : `Rien sur YouTube pour « ${youtube.found.query} »`}</h2>
    {@render cards(shown)}
    {#if shown.length < videos.length}<button class="pill more" onclick={() => (expanded = youtube.found)}>Voir {videos.length - shown.length} autres vidéos</button>{/if}
  {/if}
</section>

{#if youtube.similar && !youtube.searching}
  {const { title, videos } = $derived(youtube.similar)}
  {#if !videos || videos.length}
    <section class="similar" aria-live="polite" aria-busy={!videos}>
      <h2>{title}</h2>
      {#if videos}{@render cards(videos)}{:else}{@render waiting(8, title)}{/if}
    </section>
  {/if}
{/if}

<style>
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
