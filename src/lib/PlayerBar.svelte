<script lang="ts">
  import Heart from "@lucide/svelte/icons/heart";
  import ListMusic from "@lucide/svelte/icons/list-music";
  import Pause from "@lucide/svelte/icons/pause";
  import Play from "@lucide/svelte/icons/play";
  import Repeat from "@lucide/svelte/icons/repeat";
  import Repeat1 from "@lucide/svelte/icons/repeat-1";
  import Shuffle from "@lucide/svelte/icons/shuffle";
  import SkipBack from "@lucide/svelte/icons/skip-back";
  import SkipForward from "@lucide/svelte/icons/skip-forward";
  import Volume2 from "@lucide/svelte/icons/volume-2";
  import VolumeX from "@lucide/svelte/icons/volume-x";
  import Cover from "./Cover.svelte";
  import { albumKey, artistKey, formatTime, library } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";

  let { queueOpen = $bindable() }: { queueOpen: boolean } = $props();

  const REPEAT = { off: "Répétition désactivée", all: "Répéter la file", one: "Répéter le titre" };
  const track = $derived(player.current);
  const level = $derived(player.muted ? 0 : player.volume);
</script>

<footer aria-label="Lecteur">
  <div class="now">
    {#if track}
      <div class="art"><Cover src={track.cover} name={track.album || track.title} /></div>
      <div class="text">
        {#if track.album}
          <a class="clip name" href="#/album/{encodeURIComponent(albumKey(track))}">{track.title}</a>
        {:else}<span class="clip name">{track.title}</span>{/if}
        <a class="clip muted" href="#/artiste/{encodeURIComponent(artistKey(track))}">{track.artist || "Artiste inconnu"}</a>
      </div>
      <button class={["icon", { on: track.likedAt }]} aria-pressed={!!track.likedAt} onclick={() => library.toggleLike(track)} title="Favori" aria-label="Favori : titre en cours"><Heart size={18} fill={track.likedAt ? "currentColor" : "none"} /></button>
    {/if}
  </div>

  <div class="center">
    <div class="buttons">
      <button class={["icon", { on: player.shuffle }]} aria-pressed={player.shuffle} onclick={() => player.toggleShuffle()} title="Lecture aléatoire" aria-label="Lecture aléatoire"><Shuffle size={18} /></button>
      <button class="icon" disabled={!track} onclick={() => player.previous()} title="Précédent" aria-label="Précédent"><SkipBack size={20} fill="currentColor" /></button>
      <button class="main" disabled={!track} onclick={() => player.toggle()} aria-label={player.playing ? "Pause" : "Lire"}>
        {#if player.playing}<Pause size={20} fill="currentColor" />{:else}<Play size={20} fill="currentColor" />{/if}
      </button>
      <button class="icon" disabled={!track} onclick={() => player.next()} title="Suivant" aria-label="Suivant"><SkipForward size={20} fill="currentColor" /></button>
      <button class={["icon", { on: player.repeat !== "off" }]} onclick={() => player.cycleRepeat()} title={REPEAT[player.repeat]} aria-label={REPEAT[player.repeat]}>
        {#if player.repeat === "one"}<Repeat1 size={18} />{:else}<Repeat size={18} />{/if}
      </button>
    </div>
    <div class="seek muted">
      <time>{formatTime(player.position)}</time>
      <input
        type="range" min="0" max={player.duration || 1} step="0.1" value={player.position} disabled={!track}
        style:--fill="{(player.position / (player.duration || 1)) * 100}%"
        oninput={(e) => player.seek(e.currentTarget.valueAsNumber)}
        aria-label="Position" aria-valuetext={formatTime(player.position)}
      />
      <time>{formatTime(player.duration)}</time>
    </div>
  </div>

  <div class="side">
    <button class="icon" onclick={() => player.toggleMute()} aria-pressed={player.muted} title="Muet" aria-label="Muet">
      {#if level === 0}<VolumeX size={18} />{:else}<Volume2 size={18} />{/if}
    </button>
    <input
      class="volume" type="range" min="0" max="1" step="0.01" value={level} style:--fill="{level * 100}%"
      oninput={(e) => player.setVolume(e.currentTarget.valueAsNumber)} aria-label="Volume"
    />
    <button class={["icon", { on: queueOpen }]} aria-pressed={queueOpen} onclick={() => (queueOpen = !queueOpen)} title="File d'attente" aria-label="File d'attente"><ListMusic size={18} /></button>
  </div>
</footer>

<style>
  footer {
    grid-area: player; display: grid; grid-template-columns: minmax(0, 1fr) minmax(320px, 1.4fr) minmax(0, 1fr);
    align-items: center; gap: 24px; padding: 0 20px; background: var(--surface); border-top: 1px solid var(--line);
  }
  .now { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .art { width: 56px; flex: none; }
  .now .icon { flex: none; }
  .text { display: grid; min-width: 0; }
  .name { font-weight: 600; }
  .text a:hover { text-decoration: underline; }
  .center { display: grid; gap: 4px; }
  .buttons { display: flex; justify-content: center; align-items: center; gap: 8px; }
  .main { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: var(--text); color: var(--bg); }
  .seek { display: grid; grid-template-columns: 44px 1fr 44px; align-items: center; gap: 8px; font-size: 12px; font-variant-numeric: tabular-nums; }
  .seek time:first-child { text-align: right; }
  .side { display: flex; justify-content: flex-end; align-items: center; gap: 4px; }
  .volume { max-width: 110px; margin-right: 8px; }
</style>
