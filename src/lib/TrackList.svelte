<script lang="ts">
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import GripVertical from "@lucide/svelte/icons/grip-vertical";
  import Heart from "@lucide/svelte/icons/heart";
  import Pause from "@lucide/svelte/icons/pause";
  import Play from "@lucide/svelte/icons/play";
  import { tick } from "svelte";
  import Cover from "./Cover.svelte";
  import { heart } from "./fx.ts";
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

  const ROW = 52;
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

<div class={["head", { numbered }]} aria-hidden="true">
  <span>{numbered ? "N°" : "Titre"}</span><span>{numbered ? "Titre" : ""}</span>{#if !numbered}<span class="album">{note ? "Écoute" : "Album"}</span>{/if}<span></span><span class="time">Durée</span>
</div>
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
      <div class="title">
        <button class="clip name" tabindex="-1" onclick={() => activate(track, i)}>{track.title}</button>
        {#if !numbered || track.artist !== track.albumArtist}
          <a class="clip artist" href="#/artiste/{encodeURIComponent(artistKey(track))}">{track.artist || "Artiste inconnu"}</a>
        {/if}
      </div>
      {#if numbered}
        <!-- page d'un album : son nom est déjà en titre -->
      {:else if note}
        <span class="clip album">{note(track)}</span>
      {:else if track.album}
        <a class="clip album" href="#/album/{encodeURIComponent(albumKey(track))}">{track.album}</a>
      {:else}<span class="album"></span>{/if}
      <span class="actions">
        {#if playlist}
          <button
            class="icon grip" title="Glisser pour déplacer" aria-label="Déplacer avec les flèches : {track.title}"
            onpointerdown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag = { from: i, to: i }; }}
            onpointermove={follow} onpointerup={release} onpointercancel={() => (drag = null)} onkeydown={(e) => moveByKey(e, i)}
          ><GripVertical size={18} /></button>
        {/if}
        <button class="icon" onclick={(e) => openMenu(e, track, playlist)} title="Plus d'actions" aria-label="Actions : {track.title}" aria-haspopup="menu"><Ellipsis size={18} /></button>
      </span>
      <time>{formatTime(track.durationMs / 1000)}</time>
      <button class={["icon", "heart", { on: track.likedAt }]} aria-pressed={!!track.likedAt} onclick={(e) => { if (!track.likedAt) heart(e.currentTarget); library.toggleLike(track); }} title="Favori" aria-label="Favori : {track.title}"><Heart size={18} fill={track.likedAt ? "currentColor" : "none"} /></button>
    </li>
  {/each}
</ol>

<style>
  ol { container-type: inline-size; }
  li, .head { display: grid; grid-template-columns: 40px minmax(0, 1fr) minmax(0, 27%) 80px 64px 44px; align-items: center; column-gap: 14px; }
  li.numbered, .head.numbered { grid-template-columns: 40px minmax(0, 1fr) 80px 64px 44px; }
  .head { height: 32px; font-size: 12px; }
  .head span { color: var(--dim); }
  li {
    position: relative; height: 52px; border-top: 1px solid var(--raised); background: var(--bg);
    /* Rendu limité aux lignes visibles : une grande bibliothèque reste fluide. */
    content-visibility: auto; contain-intrinsic-size: auto 52px;
  }
  .play { position: relative; width: 40px; height: 40px; }
  .number { display: grid; align-items: center; height: 100%; color: var(--dim); }
  .glyph { position: absolute; inset: 0; display: grid; place-items: center; color: var(--text); background: rgb(20 20 19 / 0.72); opacity: 0; }
  .number + .glyph { justify-items: start; background: var(--bg); }
  li:hover .glyph, .play:focus-visible .glyph { opacity: 1; }
  .title { display: grid; gap: 2px; min-width: 0; }
  .name { font-weight: 700; line-height: 18px; }
  .artist { justify-self: start; max-width: 100%; font-size: 12px; line-height: 16px; color: var(--muted); }
  .active .name { color: var(--accent-soft); }
  .album, time { color: var(--soft); }
  a:hover { color: var(--accent-soft); }
  .actions { display: flex; justify-content: flex-end; opacity: 0; }
  li:hover .actions, li:focus-within .actions { opacity: 1; }
  time, .time { text-align: right; font-variant-numeric: tabular-nums; }
  .heart { width: 44px; color: #87867f; }
  .heart.on { color: var(--text); }
  .heart:hover:enabled { color: var(--accent-soft); }
  .grip { cursor: grab; touch-action: none; }
  .held { z-index: 1; background: var(--raised); }
  .held .grip { cursor: grabbing; }

  /* Liste étroite : ni album ni place réservée aux actions, elles passent par-dessus la durée. */
  @container (max-width: 620px) {
    li, li.numbered { grid-template-columns: 40px minmax(0, 1fr) 64px 44px; }
    .album { display: none; }
    .actions { position: absolute; right: 44px; padding-left: 12px; background: inherit; }
  }
</style>
