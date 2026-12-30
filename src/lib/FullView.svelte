<script lang="ts">
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import { onMount } from "svelte";
  import Cover from "./Cover.svelte";
  import { backdrop, calm } from "./fx.ts";
  import type { Track } from "./library.svelte.ts";
  import { coverUrl } from "./pixels.ts";
  import { player } from "./player.svelte.ts";
  import Stage from "./Stage.svelte";

  let { track }: { track: Track } = $props();
  let view: HTMLElement;
  let card: HTMLElement;
  let scene = $state.raw<ReturnType<typeof backdrop>>();

  const previous = $derived(player.neighbour(-1));
  const next = $derived(player.neighbour(1));

  onMount(() => {
    if (calm()) return;
    // Constante exprès : si la vue se ferme aussitôt, `scene` se lirait encore vide au nettoyage.
    const made = (scene = backdrop(view, card, player.playing));
    made.show(coverUrl(track.cover, track.album || track.title));
    return made.stop;
  });

  // En lecture, la pochette et son décor battent avec les basses.
  $effect(() => {
    if (!scene) return;
    scene.play(player.playing);
    if (!player.playing) return;
    let next = requestAnimationFrame(function beat() {
      next = requestAnimationFrame(beat);
      const force = player.beat();
      scene!.beat(force);
      card.style.scale = String(1 + 0.035 * force);
    });
    return () => {
      cancelAnimationFrame(next);
      card.style.scale = "";
    };
  });
</script>

{#snippet side(neighbour: { index: number; track: Track } | undefined, place: string, label: string)}
  {#key neighbour?.track.id}
    {#if neighbour}
      <button class={["side", "fresh", place]} onclick={() => player.jump(neighbour.index)} aria-label="{label} : {neighbour.track.title}" title={neighbour.track.title}>
        <Cover src={neighbour.track.cover} name={neighbour.track.album || neighbour.track.title} />
      </button>
    {/if}
  {/key}
{/snippet}

<div class={["full", { paused: !player.playing }]} bind:this={view}>
  {@render side(previous, "left", "Titre précédent")}
  <div class="card" bind:this={card}><Stage src={track.cover} name={track.album || track.title} turn={track.id} onturn={(url) => scene?.show(url)} /></div>
  {@render side(next, "right", "Titre suivant")}
  <button class="glass" onclick={() => history.back()} aria-label="Quitter le plein écran"><ChevronDown size={22} /></button>
</div>

<style>
  .full { --side: min(46vh, 34vw); position: absolute; inset: 0; overflow: hidden; perspective: 1000px; }
  .card, .side { position: absolute; top: calc(50% - 44px); left: 50%; border-radius: 10px; }
  .card { width: var(--side); margin: calc(var(--side) / -2); box-shadow: 0 0 0 1.5px rgb(250 249 245 / 0.5), 0 24px 80px rgb(0 0 0 / 0.6); overflow: clip; animation: frame 0.4s 0.45s backwards; }
  /* Le cadre attend que la pochette ait fini de glisser jusqu'à lui. */
  @keyframes frame { from { box-shadow: none; } }
  /* Titres voisins : deux panneaux qui flottent de part et d'autre. */
  .side {
    --small: calc(var(--side) * 0.52); --lean: 34deg; --far: calc(var(--side) * 1.18);
    width: var(--small); margin: calc(var(--small) / -2); overflow: clip;
    transform: translateX(var(--far)) rotateY(calc(var(--lean) * -1));
    box-shadow: 0 0 0 2px var(--accent-soft), 0 0 34px rgb(217 119 87 / 0.55);
    animation: float 5s ease-in-out infinite alternate;
    transition: opacity 0.5s, scale 0.6s cubic-bezier(0.2, 1.5, 0.4, 1), transform 0.35s cubic-bezier(0.2, 0.8, 0.3, 1);
  }
  .left { --far: calc(var(--side) * -1.18); --lean: -34deg; animation-delay: -2.4s; }
  .paused .side { animation-play-state: paused; }
  .side:hover { --lean: 14deg; }
  .left:hover { --lean: -14deg; }
  @keyframes float { from { translate: 0 -9px; } to { translate: 0 9px; } }
  @starting-style { .side { opacity: 0; scale: 0.4; } }
  .glass { position: absolute; z-index: 2; left: 24px; top: 24px; display: grid; place-items: center; width: 48px; height: 48px; border-radius: 50%; }
</style>
