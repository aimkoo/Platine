<script lang="ts">
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import Download from "@lucide/svelte/icons/download";
  import Play from "@lucide/svelte/icons/play";
  import X from "@lucide/svelte/icons/x";
  import { shock } from "./fx.ts";
  import { formatTime, library, plural } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";
  import { albumLink, isBusy, linkTo, youtube, type Video } from "./youtube.svelte.ts";

  let { id }: { id: string } = $props();

  const album = $derived(youtube.albums?.list.find((album) => album.id === id));
  const tracks = $derived(album?.tracks ?? []);
  const owned = $derived(new Map(library.tracks.map((track) => [track.youtubeId, track])));
  const mine = $derived(tracks.flatMap((track) => owned.get(track.id) ?? []));
  const jobs = $derived(new Map(youtube.jobs.map((job) => [job.url, job])));
  const job = $derived(jobs.get(albumLink(id)));
  /** Un album en partie gratuit se télécharge titre par titre : ceux en route, si plus rien d'autre ne manque. */
  const singles = $derived.by(() => {
    const missing = album?.whole ? [] : tracks.filter((track) => !owned.has(track.id));
    const busy = missing.flatMap((track) => jobs.get(linkTo(track)) ?? []).filter(isBusy);
    return busy.length === missing.length ? busy : [];
  });

  function act(event: MouseEvent, track: Video) {
    const [own, single] = [owned.get(track.id), jobs.get(linkTo(track))];
    if (own) player.play(mine, mine.indexOf(own));
    else if (single && isBusy(single)) youtube.cancel(single);
    else if (album) {
      shock(event.currentTarget as Element);
      youtube.addTrack(album, track);
    }
  }
</script>

<a class="back muted" href="#/youtube/albums"><ChevronLeft size={18} />Albums</a>
{#if album}
  <div class="record">
    <section>
      <div data-hero><img class="cover" src={album.cover} alt="" draggable="false" /></div>
      <h1>{album.title}</h1>
      <p class="muted">{[album.artist, album.year].filter(Boolean).join(", ")}<br />{album.kind}, {plural(album.total, "titre")}</p>
      {#if tracks.length < album.total}<p class="muted">{plural(tracks.length, "titre")} gratuit{tracks.length > 1 ? "s" : ""}. Le reste demande un abonnement YouTube Music Premium.</p>{/if}
      <div class="actions">
        {#if job && isBusy(job)}
          <button class="pill" onclick={() => youtube.cancel(job)}><X size={18} />Annuler</button>
        {:else if singles.length}
          <button class="pill" onclick={() => singles.forEach((job) => youtube.cancel(job))}><X size={18} />Annuler</button>
        {:else if mine.length < tracks.length}
          <button class="pill primary" onclick={(e) => { shock(e.currentTarget); youtube.addAlbum(album); }}>
            <Download size={18} />{mine.length ? "Télécharger la suite" : album.whole ? "Télécharger l'album" : `Télécharger ${tracks.length > 1 ? `les ${tracks.length} titres` : "le titre"}`}
          </button>
        {/if}
        {#if mine.length}<button class={["pill", { primary: mine.length === tracks.length }]} onclick={() => player.play(mine, 0)}>Lire</button>{/if}
      </div>
      <div class="state" role="status">
        {#if job}
          {#if isBusy(job)}<progress max="100" value={job.percent || undefined} aria-label="Progression de l'album"></progress>{/if}
          <small class={{ failed: job.state === "failed" }}>{job.detail}</small>
        {:else if mine.length}<small>{mine.length === tracks.length ? "Dans ta bibliothèque" : `${mine.length} sur ${tracks.length} dans ta bibliothèque`}</small>{/if}
      </div>
    </section>
    <section>
      <ol>
        {#each tracks as track (track.id)}
          {const own = $derived(owned.has(track.id))}
          {const single = $derived(jobs.get(linkTo(track)))}
          {const loading = $derived(!own && ((single && isBusy(single)) || (job?.state === "running" && job.index === track.playlist_index)))}
          {const label = $derived(`${own ? "Lire" : single && isBusy(single) ? "Annuler" : "Télécharger"} : ${track.title}`)}
          <li class={{ own }}>
            <span class="number">{track.playlist_index}</span>
            <button class="clip name" tabindex="-1" aria-hidden="true" onclick={(e) => act(e, track)}>{track.title}</button>
            <small class={["clip", single?.state === "failed" ? "failed" : "muted"]}>{single?.state === "failed" ? single.detail : loading ? "Téléchargement…" : ""}</small>
            <time>{formatTime(track.duration)}</time>
            <button class="icon" onclick={(e) => act(e, track)} title={label} aria-label={label}>
              {#if own}<Play size={18} fill="currentColor" />{:else if single && isBusy(single)}<X size={18} />{:else}<Download size={18} />{/if}
            </button>
          </li>
        {/each}
      </ol>
    </section>
  </div>
{:else}
  <p class="muted">Cet album n'est plus affiché. Relance une recherche pour le retrouver.</p>
{/if}

<style>
  .back { display: inline-flex; align-items: center; gap: 6px; height: 40px; margin: -10px 0 12px -5px; }
  .record { display: grid; grid-template-columns: minmax(200px, 320px) minmax(0, 1.4fr); gap: 40px; }
  h1 { margin-top: 18px; }
  section > p { margin-top: 6px; line-height: 1.5; }
  .actions { display: flex; flex-wrap: wrap; gap: 10px; padding-top: 18px; }
  .state { display: grid; gap: 8px; min-height: 40px; padding-top: 14px; color: var(--muted); }
  .failed { color: var(--accent-soft); }

  li { display: grid; grid-template-columns: 32px minmax(0, 1fr) fit-content(50%) 56px 44px; align-items: center; column-gap: 14px; height: 48px; border-top: 1px solid var(--raised); }
  .number { color: var(--dim); font-variant-numeric: tabular-nums; }
  .name { font-weight: 700; line-height: 18px; }
  li:not(.own) .name { color: var(--soft); font-weight: 400; }
  time { text-align: right; color: var(--soft); font-variant-numeric: tabular-nums; }
</style>
