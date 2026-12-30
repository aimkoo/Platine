<script lang="ts">
  import Cover from "./Cover.svelte";
  import { shock, summon } from "./fx.ts";
  import { albumKey, formatTime, library, type Track } from "./library.svelte.ts";
  import { coverUrl } from "./pixels.ts";
  import { player } from "./player.svelte.ts";
  import Stage from "./Stage.svelte";

  const track = $derived(player.current);
  const byDate = (a: { addedAt: number }, b: { addedAt: number }) => b.addedAt - a.addedAt;
  const albums = $derived(library.albums.filter((a) => !track?.album || a.key !== albumKey(track)).sort(byDate).slice(0, 6));
  // Peu d'albums, comme après des imports YouTube : les titres seuls complètent la grille.
  const singles = $derived(library.tracks.filter((t) => !t.album && t !== track).slice(0, 6 - albums.length));

  const starters = $derived([
    { name: "Mix sans fin", detail: "Tes favoris, tes habitudes et des oubliés", start: () => player.playMix() },
    { name: "Tout mélanger", detail: "Toute ta bibliothèque, dans le désordre", start: () => player.playShuffled(library.tracks) },
    ...(library.favorites.length
      ? [{ name: "Favoris", detail: "Du plus récent au plus ancien", start: () => player.play(library.favorites, 0) }]
      : []),
  ]);
  const start = (single: Track) => player.play([single], 0);

  function launch(event: MouseEvent, start: () => void) {
    shock(event.currentTarget as Element);
    start();
    // Les titres à venir tournent autour de la grande pochette, puis s'y engouffrent.
    const { entries, index } = player.queue;
    summon(entries.slice(index + 1, index + 12).flatMap(({ id }) => library.byId.get(id) ?? []).map((t) => coverUrl(t.cover, t.album || t.title)));
  }
</script>

<div class="grid">
  <section class="big" aria-label={track ? "Lecture en cours" : "Pour commencer"}>
    <!-- Le même lien avant et pendant la lecture : la pochette du mix se défait en celle du premier titre. -->
    <a
      href="#/lecture" role={track ? undefined : "button"} aria-label={track ? "Afficher la pochette en grand" : "Lancer le mix sans fin"}
      onclick={(e) => { if (!track) { e.preventDefault(); launch(e, () => player.playMix()); } }}
    ><Stage src={track?.cover} name={track ? track.album || track.title : "Mix sans fin"} turn={track?.id} /></a>
    {#key track?.id}
      <div class="fresh">
        <h1>{track?.title ?? "Mix sans fin"}</h1>
        <p>{track ? [track.artist || "Artiste inconnu", track.album !== track.title && track.album].filter(Boolean).join(", ") : "Tes favoris, tes habitudes et des oubliés."}</p>
      </div>
    {/key}
  </section>
  {#each albums as album (album.key)}
    <a class="tile" href="#/album/{encodeURIComponent(album.key)}"><Cover src={album.cover} name={album.name} /><b class="clip">{album.name}</b><small class="clip muted">{album.subtitle}</small></a>
  {/each}
  {#each singles as single (single.id)}
    <button class="tile" onclick={() => start(single)}><Cover src={single.cover} name={single.title} /><b class="clip">{single.title}</b><small class="clip muted">{single.artist || "Artiste inconnu"}</small></button>
  {/each}
</div>

<div class="lists">
  <section>
    <h2>Derniers ajouts</h2>
    {#each library.tracks.slice(0, 4) as added, i (added.id)}
      <button class="row" onclick={() => player.play(library.tracks, i)}>
        <span class="art"><Cover src={added.cover} name={added.album || added.title} /></span>
        <span class="text"><b class={["clip", { active: added === track }]}>{added.title}</b><small class="clip muted">{added.artist || "Artiste inconnu"}</small></span>
        <time class="muted">{formatTime(added.durationMs / 1000)}</time>
      </button>
    {/each}
  </section>
  <section>
    <h2>À lancer</h2>
    {#each starters as { name, detail, start } (name)}
      <button class="row" onclick={(e) => launch(e, start)}>
        <span class="art"><Cover src={null} {name} /></span>
        <span class="text"><b class={{ active: name === "Mix sans fin" && player.mixing }}>{name}</b><small class="clip muted">{detail}</small></span>
      </button>
    {/each}
  </section>
</div>

<style>
  .grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 24px 20px; }
  .big { grid-area: span 2 / span 2; }
  h1 { margin-top: 12px; font-size: 24px; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  p { margin-top: 2px; color: var(--soft); }
  .tile { min-width: 0; align-self: start; }
  .tile b, .tile small { display: block; }
  .tile b { padding-top: 8px; }
  .lists { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 24px 40px; padding-top: 28px; }
  .lists section { min-width: 0; }
  h2 { margin-bottom: 4px; }
  .row { display: flex; align-items: center; gap: 14px; width: 100%; height: 52px; }
  .art { width: 40px; flex: none; }
  .text { display: grid; flex: 1; min-width: 0; }
  .active { color: var(--accent-soft); }
  time { font-size: 13px; }
  @media (max-width: 1180px) {
    .grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .tile:nth-last-child(-n + 2):nth-child(n + 6) { display: none; }
  }
</style>
