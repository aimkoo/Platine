<script lang="ts">
  import Download from "@lucide/svelte/icons/download";
  import Play from "@lucide/svelte/icons/play";
  import X from "@lucide/svelte/icons/x";
  import { onMount, untrack } from "svelte";
  import { absorb, shock } from "./fx.ts";
  import { formatTime, library } from "./library.svelte.ts";
  import { coverUrl } from "./pixels.ts";
  import { player } from "./player.svelte.ts";
  import { isLink, linkTo, youtube, type Job } from "./youtube.svelte.ts";

  const megabytes = (bytes: number) => Math.round(bytes / 1e6);
  const short = new Intl.NumberFormat("fr", { notation: "compact" });

  const videos = $derived(youtube.found?.videos ?? []);
  const jobs = $derived(new Map(youtube.jobs.map((job) => [job.url, job])));
  const owned = $derived(new Map(library.tracks.map((track) => [track.youtubeId, track])));
  // Une vidéo affichée montre elle-même sa progression.
  const others = $derived.by(() => {
    const shown = new Set(youtube.searching ? [] : videos.map(linkTo));
    return youtube.jobs.filter((job) => !shown.has(job.url));
  });

  onMount(() => void youtube.load());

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
    const text = youtube.query.trim();
    if (!text) return;
    if (!isLink(text)) return youtube.search(text);
    youtube.add(text);
    youtube.query = "";
  }
</script>

{#if youtube.ready}
  <form class="prompt" {onsubmit}>
    <b aria-hidden="true">&gt;</b>
    <input type="search" bind:value={youtube.query} placeholder="titre, artiste, ou lien YouTube" aria-label="Chercher sur YouTube, ou coller un lien" autocomplete="off" spellcheck="false" {@attach (input) => input.focus()} />
    <button class="go" disabled={!youtube.query.trim()}>{isLink(youtube.query) ? "Télécharger" : "Chercher"}</button>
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
      <button class="pill primary" onclick={() => youtube.install()}><Download size={18} />Installer les outils</button>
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

<section aria-live="polite" aria-busy={!!youtube.searching}>
  {#if youtube.searching}
    <h2>Recherche de « {youtube.searching} »…</h2>
    <div class="grid" aria-hidden="true">
      {#each { length: 12 }, i}<div class="waiting" style:animation-delay="{i * 90}ms"><img src={coverUrl(null, youtube.searching + i)} alt="" /></div>{/each}
    </div>
  {:else if youtube.found}
    <h2>{videos.length ? `Vidéos pour « ${youtube.found.query} »` : `Rien sur YouTube pour « ${youtube.found.query} »`}</h2>
    <ul class="grid">
      {#each videos as video, i (video.id)}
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
  {/if}
</section>

<style>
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
