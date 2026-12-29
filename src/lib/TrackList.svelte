<script lang="ts">
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import GripVertical from "@lucide/svelte/icons/grip-vertical";
  import Heart from "@lucide/svelte/icons/heart";
  import Pause from "@lucide/svelte/icons/pause";
  import Play from "@lucide/svelte/icons/play";
  import { tick } from "svelte";
  import Cover from "./Cover.svelte";
  import { albumKey, artistKey, formatTime, library, type Playlist, type Track } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";
  import { openMenu } from "./TrackMenu.svelte";

  interface Props {
    tracks: Track[];
    /** Page d'un album : numéro de piste au lieu de la pochette. */
    numbered?: boolean;
    /** Texte affiché à la place de l'album. */
    note?: (track: Track) => string;
    /** Page d'une playlist : les titres peuvent être déplacés et retirés. */
    playlist?: Playlist;
  }
  let { tracks, numbered = false, note, playlist }: Props = $props();

  const ROW = 56;
  let list: HTMLElement;
  let drag = $state<{ from: number; to: number } | null>(null);

  function move(from: number, to: number) {
    if (!playlist || to === from || to < 0 || to >= tracks.length) return;
    const trackIds = playlist.trackIds.toSpliced(from, 1).toSpliced(to, 0, playlist.trackIds[from]);
    library.savePlaylist({ ...playlist, trackIds });
  }

  function follow(event: PointerEvent) {
    if (!drag) return;
    const row = Math.floor((event.clientY - list.getBoundingClientRect().top) / ROW);
    drag.to = Math.max(0, Math.min(row, tracks.length - 1));
  }

  function release() {
    if (drag) move(drag.from, drag.to);
    drag = null;
  }

  async function moveByKey(event: KeyboardEvent, from: number) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const grip = event.currentTarget as HTMLElement;
    move(from, from + step);
    await tick();
    grip.focus();
  }

  /** Pendant le glissement, la ligne tenue suit la souris et les autres lui font de la place. */
  function shift(i: number) {
    if (!drag) return 0;
    const { from, to } = drag;
    if (i === from) return (to - from) * ROW;
    if (i > from && i <= to) return -ROW;
    return i < from && i >= to ? ROW : 0;
  }

  function activate(track: Track, index: number) {
    if (player.current?.id === track.id) player.toggle();
    else player.play(tracks, index);
  }
</script>

<ol bind:this={list}>
  {#each tracks as track, i (track.id)}
    {const active = $derived(player.current?.id === track.id)}
    <li class={{ active, numbered, held: drag?.from === i }} style:translate="0 {shift(i)}px" oncontextmenu={(e) => openMenu(e, track, playlist)}>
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
      {:else if note}
        <span class="clip muted album">{note(track)}</span>
      {:else if track.album}
        <a class="clip muted album" href="#/album/{encodeURIComponent(albumKey(track))}">{track.album}</a>
      {:else}<span class="album"></span>{/if}
      <span class="actions">
        {#if playlist}
          <button
            class="icon grip" title="Glisser pour déplacer" aria-label="Déplacer avec les flèches : {track.title}"
            onpointerdown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag = { from: i, to: i }; }}
            onpointermove={follow} onpointerup={release} onpointercancel={() => (drag = null)} onkeydown={(e) => moveByKey(e, i)}
          ><GripVertical size={18} /></button>
        {/if}
        <button class={["icon", { on: track.likedAt }]} aria-pressed={!!track.likedAt} onclick={() => library.toggleLike(track)} title="Favori" aria-label="Favori : {track.title}"><Heart size={18} fill={track.likedAt ? "currentColor" : "none"} /></button>
        <button class="icon" onclick={(e) => openMenu(e, track, playlist)} title="Plus d'actions" aria-label="Actions : {track.title}" aria-haspopup="menu"><Ellipsis size={18} /></button>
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
  .actions { display: flex; justify-content: flex-end; }
  .actions .icon:not(.on) { opacity: 0; }
  li:hover .actions .icon, li:focus-within .actions .icon { opacity: 1; }
  .grip { cursor: grab; touch-action: none; }
  .held { z-index: 1; background: var(--raised); }
  .held .grip { cursor: grabbing; }
  time { text-align: right; font-variant-numeric: tabular-nums; }

  /* Liste étroite : artiste sous le titre, actions par-dessus la durée au survol. */
  @container (max-width: 640px) {
    li, li.numbered { grid-template: "play title time" 1fr "play artist time" 1fr / 40px minmax(0, 1fr) 60px; }
    .play { grid-area: play; }
    .title { grid-area: title; align-self: end; }
    .artist { grid-area: artist; align-self: start; font-size: 13px; }
    .album { display: none; }
    time { grid-area: time; }
    .actions { position: absolute; right: 4px; padding-left: 12px; background: var(--surface); opacity: 0; }
    li:hover .actions, li:focus-within .actions { opacity: 1; }
  }
</style>
