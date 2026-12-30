<script lang="ts">
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import { starfield } from "./fx.ts";
  import type { Track } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";
  import Stage from "./Stage.svelte";

  let { track }: { track: Track } = $props();
  let zoom: HTMLElement;

  // En lecture : des étoiles filent et la pochette bat avec les basses.
  $effect(() => {
    if (!player.playing) return;
    const stop = starfield(() => {
      const beat = player.beat();
      zoom.style.scale = String(1 + 0.035 * beat);
      return beat;
    });
    return () => {
      stop();
      zoom.style.scale = "";
    };
  });
</script>

<div class="full">
  <div class="zoom" bind:this={zoom}><Stage src={track.cover} name={track.album || track.title} turn={track.id} /></div>
  <button class="glass" onclick={() => history.back()} aria-label="Quitter le plein écran"><ChevronDown size={22} /></button>
</div>

<style>
  .full { position: absolute; inset: 0; overflow: hidden; }
  .zoom, .full :global([data-hero]) { height: 100%; }
  .full :global(.cover) { height: 100%; aspect-ratio: auto; }
  button { position: absolute; z-index: 2; left: 24px; top: 24px; display: grid; place-items: center; width: 48px; height: 48px; border-radius: 50%; }
</style>
