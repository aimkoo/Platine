<script lang="ts">
  import { untrack } from "svelte";
  import { calm, swapCover } from "./fx.ts";
  import { coverUrl } from "./pixels.ts";

  /** Grande pochette du titre en cours : elle se désagrège à chaque nouveau titre (`turn`), même sur un même album. */
  let { src, name, turn, onturn }: { src: string | null | undefined; name: string; turn: number | undefined; onturn?: (url: string) => void } = $props();

  const wanted = $derived(coverUrl(src, name));
  let shown = $state(untrack(() => wanted));
  let hidden = $state(false);
  let box: HTMLElement;
  let last = untrack(() => turn);

  $effect(() => {
    if (turn === last || calm()) {
      last = turn;
      shown = wanted; // premier affichage, ou nouvelle pochette du même titre
      untrack(() => onturn?.(wanted));
      return;
    }
    last = turn;
    const stop = swapCover(box, untrack(() => shown), wanted, {
      start: () => (hidden = true),
      middle() {
        shown = wanted;
        onturn?.(wanted);
      },
      end: () => (hidden = false),
    });
    return () => {
      stop();
      hidden = false;
    };
  });
</script>

<div bind:this={box} data-hero><img class={["cover", { hidden }]} src={shown} alt="" draggable="false" /></div>

<style>
  .hidden { opacity: 0; }
</style>
