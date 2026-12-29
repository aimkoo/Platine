<script lang="ts">
  import Pause from "@lucide/svelte/icons/pause";
  import Shuffle from "@lucide/svelte/icons/shuffle";
  import Cover from "./Cover.svelte";
  import Grid from "./Grid.svelte";
  import { library } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";
  import TrackList from "./TrackList.svelte";

  const track = $derived(player.current);
</script>

<section class="hero">
  <div class="deck">
    <div class={["disc", { spinning: player.playing }]}>
      <div class="label"><Cover src={track?.cover} name={track?.album || track?.title || "Platine"} round /></div>
    </div>
  </div>
  <div class="pitch">
    <h1>{track ? track.title : "Pose un disque, laisse tourner."}</h1>
    <p class="muted">
      {#if track}{track.artist || "Artiste inconnu"}{:else}Toute ta bibliothèque, dans le désordre.{/if}
    </p>
    <div class="actions">
      {#if player.playing}
        <button class="pill" onclick={() => player.toggle()}><Pause size={18} fill="currentColor" />Pause</button>
      {/if}
      <button class="pill primary" onclick={() => player.playShuffled(library.tracks)}><Shuffle size={18} />Tout mélanger</button>
    </div>
  </div>
</section>

<section>
  <h2>Derniers ajouts</h2>
  <TrackList tracks={library.tracks.slice(0, 5)} />
</section>

{#if library.albums.length}
  <section>
    <h2>Albums</h2>
    <Grid groups={library.albums.slice(0, 12)} kind="album" />
  </section>
{/if}

<style>
  section { margin-bottom: 40px; }
  h2 { margin-bottom: 14px; }
  .hero { display: flex; align-items: center; gap: 40px; padding: 8px 0 12px; }
  .deck { flex: none; }
  .disc {
    display: grid; place-items: center; width: 232px; aspect-ratio: 1; border-radius: 50%;
    background:
      conic-gradient(from 40deg, transparent 0 8%, rgb(255 255 255 / 0.09) 12%, transparent 17% 50%, rgb(255 255 255 / 0.07) 60%, transparent 66%),
      repeating-radial-gradient(circle, #1d1b21 0 2px, #131117 2px 5px);
    box-shadow: 0 0 0 1px var(--line), 0 24px 60px -20px rgb(162 56 255 / 0.45);
    animation: spin 5s linear infinite paused;
  }
  .spinning { animation-play-state: running; }
  .label { width: 41%; }
  .pitch { min-width: 0; }
  .pitch h1 { font-size: clamp(30px, 4vw, 48px); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .pitch p { font-size: 16px; margin: 10px 0 24px; }
  .actions { display: flex; gap: 12px; }
  @keyframes spin { to { transform: rotate(1turn); } }
</style>
