<script lang="ts">
  import DiscAlbum from "@lucide/svelte/icons/disc-album";
  import { convertFileSrc } from "@tauri-apps/api/core";

  let { src, name = "", round = false }: { src: string | null | undefined; name?: string; round?: boolean } = $props();

  // Sans pochette : une teinte stable tirée du nom, dans la gamme bleu-violet-rose.
  const hue = $derived(230 + ([...name].reduce((sum, c) => (sum * 31 + c.codePointAt(0)!) % 997, 7) % 110));
</script>

<div class={["cover", { round }]} style:--hue={hue}>
  {#if src}
    <img src={convertFileSrc(src)} alt="" loading="lazy" draggable="false" />
  {:else}
    <DiscAlbum size="42%" strokeWidth={1.25} />
  {/if}
</div>

<style>
  .cover {
    display: grid; place-items: center; width: 100%; aspect-ratio: 1; overflow: hidden; flex: none;
    border-radius: var(--radius); color: hsl(var(--hue) 70% 82% / 0.75);
    background: linear-gradient(145deg, hsl(var(--hue) 42% 34%), hsl(var(--hue) 48% 17%));
  }
  .round { border-radius: 50%; }
  img { width: 100%; height: 100%; object-fit: cover; }
</style>
