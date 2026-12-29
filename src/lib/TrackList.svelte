<script lang="ts">
  import ListEnd from "@lucide/svelte/icons/list-end";
  import ListStart from "@lucide/svelte/icons/list-start";
  import Pause from "@lucide/svelte/icons/pause";
  import Play from "@lucide/svelte/icons/play";
  import Trash from "@lucide/svelte/icons/trash-2";
  import { ask } from "@tauri-apps/plugin-dialog";
  import Cover from "./Cover.svelte";
  import { albumKey, artistKey, formatTime, library, type Track } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";
  import { notify } from "./toast.svelte.ts";

  let { tracks, numbered = false }: { tracks: Track[]; numbered?: boolean } = $props();

  function activate(track: Track, index: number) {
    if (player.current?.id === track.id) player.toggle();
    else player.play(tracks, index);
  }

  async function erase(track: Track) {
    const sure = await ask(`« ${track.title} » sera retiré de Platine. Ton fichier d'origine n'est pas touché.`, {
      title: "Supprimer ce titre ?",
      kind: "warning",
      okLabel: "Supprimer",
      cancelLabel: "Annuler",
    });
    if (!sure) return;
    player.drop((entry) => entry.id === track.id);
    try {
      await library.remove(track);
    } catch (e) {
      notify(`Suppression impossible : ${e}`);
    }
  }
</script>

<ol>
  {#each tracks as track, i (track.id)}
    {const active = $derived(player.current?.id === track.id)}
    <li class={{ active, numbered }}>
      <button class="play" onclick={() => activate(track, i)} aria-label="{active && player.playing ? 'Pause' : 'Lire'} : {track.title}">
        {#if numbered}<span class="number">{track.trackNo ?? i + 1}</span>{:else}<Cover src={track.cover} name={track.album || track.title} />{/if}
        <span class="glyph">
          {#if active && player.playing}<Pause size={16} fill="currentColor" />{:else}<Play size={16} fill="currentColor" />{/if}
        </span>
      </button>
      <button class="title" tabindex="-1" onclick={() => activate(track, i)}>
        <span class="clip name">{track.title}</span>
      </button>
      <a class="clip muted artist" href="#/artiste/{encodeURIComponent(artistKey(track))}">{track.artist || "Artiste inconnu"}</a>
      {#if numbered}
        <!-- page d'un album : son nom est déjà en titre -->
      {:else if track.album}
        <a class="clip muted album" href="#/album/{encodeURIComponent(albumKey(track))}">{track.album}</a>
      {:else}<span class="album"></span>{/if}
      <span class="actions">
        <button class="icon" onclick={() => player.add(track, "next")} title="Lire ensuite" aria-label="Lire ensuite : {track.title}"><ListStart size={18} /></button>
        <button class="icon" onclick={() => player.add(track, "end")} title="Ajouter à la file" aria-label="Ajouter à la file : {track.title}"><ListEnd size={18} /></button>
        <button class="icon" onclick={() => erase(track)} title="Supprimer" aria-label="Supprimer : {track.title}"><Trash size={18} /></button>
      </span>
      <time class="muted">{formatTime(track.durationMs / 1000)}</time>
    </li>
  {/each}
</ol>

<style>
  ol { container-type: inline-size; }
  li {
    position: relative; display: grid; grid-template-columns: 40px minmax(0, 5fr) minmax(0, 3fr) minmax(0, 3fr) 108px 60px;
    align-items: center; column-gap: 14px; height: 56px; padding: 0 12px 0 8px; border-radius: var(--radius);
    /* Rendu limité aux lignes visibles : une grande bibliothèque reste fluide. */
    content-visibility: auto; contain-intrinsic-size: auto 56px;
  }
  li.numbered { grid-template-columns: 40px minmax(0, 5fr) minmax(0, 4fr) 108px 60px; }
  li:hover, li:focus-within { background: var(--surface); }
  .play { position: relative; display: grid; place-items: center; width: 40px; height: 40px; }
  .play :global(.cover) { border-radius: 5px; }
  .number { color: var(--muted); font-variant-numeric: tabular-nums; }
  .glyph { position: absolute; inset: 0; display: grid; place-items: center; border-radius: 5px; background: rgb(15 13 19 / 0.7); opacity: 0; }
  li:hover .glyph, .play:focus-visible .glyph, .active .glyph { opacity: 1; }
  .number + .glyph { background: var(--bg); }
  li:hover .number + .glyph { background: var(--surface); }
  .title { min-width: 0; text-align: left; display: flex; }
  .name { font-weight: 550; }
  .active .name, .active .glyph { color: var(--accent-soft); }
  a:hover { color: var(--text); text-decoration: underline; }
  .actions { display: flex; opacity: 0; }
  li:hover .actions, li:focus-within .actions { opacity: 1; }
  time { text-align: right; font-variant-numeric: tabular-nums; }

  /* Liste étroite : artiste sous le titre, actions par-dessus la durée au survol. */
  @container (max-width: 640px) {
    li, li.numbered { grid-template: "play title time" 1fr "play artist time" 1fr / 40px minmax(0, 1fr) 60px; }
    .play { grid-area: play; }
    .title { grid-area: title; align-self: end; }
    .artist { grid-area: artist; align-self: start; font-size: 13px; }
    .album { display: none; }
    time { grid-area: time; }
    .actions { position: absolute; right: 4px; padding-left: 12px; background: var(--surface); }
  }
</style>
