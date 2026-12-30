<script module lang="ts">
  import { SvelteMap } from "svelte/reactivity";
  import { convertFileSrc } from "@tauri-apps/api/core";
  import { paletteOf } from "./pixels.ts";
  import type { Group } from "./library.svelte.ts";

  const SORTS = ["Récents", "Titre", "Artiste"] as const;
  let sort = $state<(typeof SORTS)[number]>("Récents");
  let openKey = $state("");
  /** Couleurs du dos, tirées de la pochette : fond et encre. */
  const colors = new SvelteMap<string, [string, string]>();

  /** Moyenne des pixels où les plus vifs pèsent le plus : une moyenne simple donne du gris. */
  function sample(cover: string, image: HTMLImageElement) {
    const context = new OffscreenCanvas(16, 16).getContext("2d", { willReadFrequently: true })!; // sans la carte graphique : sa première relecture fige 100 ms
    context.drawImage(image, 0, 0, 16, 16);
    const { data } = context.getImageData(0, 0, 16, 16);
    const sum = [0, 0, 0];
    let total = 0;
    for (let i = 0; i < data.length; i += 4) {
      const rgb = [data[i], data[i + 1], data[i + 2]];
      const vivid = (Math.max(...rgb) - Math.min(...rgb)) / 255;
      const weight = vivid ** 2 + 0.01;
      rgb.forEach((c, j) => (sum[j] += c * weight));
      total += weight;
    }
    const [r, g, b] = sum.map((c) => Math.round(c / total));
    const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    colors.set(cover, [`rgb(${r} ${g} ${b})`, light > 0.5 ? "#141413" : "#faf9f5"]);
  }

  const spine = ({ cover, name }: Group) =>
    (cover ? colors.get(cover) : [paletteOf(name)[1], paletteOf(name)[4]]) ?? ["#262624", "#faf9f5"];
</script>

<script lang="ts">
  import Cover from "./Cover.svelte";
  import { albumKey, compare, library, summary } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";

  const albums = $derived(
    library.albums.toSorted((a, b) =>
      sort === "Récents" ? b.addedAt - a.addedAt : sort === "Titre" ? compare(a.name, b.name) : compare(a.subtitle, b.subtitle),
    ),
  );
  const playing = $derived(player.current?.album ? albumKey(player.current) : "");
  const chosen = $derived(albums.find((a) => a.key === openKey) ?? albums.find((a) => a.key === playing) ?? albums[0]);
  const link = (album: Group) => `#/album/${encodeURIComponent(album.key)}`;

  /** La molette fait défiler l'étagère, puis la page une fois au bout. */
  function onwheel(event: WheelEvent & { currentTarget: HTMLElement }) {
    const shelf = event.currentTarget;
    const before = shelf.scrollLeft;
    if (event.deltaX || event.shiftKey) return;
    shelf.scrollLeft += event.deltaY;
    if (shelf.scrollLeft !== before) event.preventDefault();
  }
</script>

{#if chosen}
  <div class="choices sorts" role="group" aria-label="Trier">
    {#each SORTS as name}<button aria-pressed={sort === name} onclick={() => (sort = name)}>{name}</button>{/each}
  </div>
  <div class="shelf" {onwheel}>
    {#each albums as album (album.key)}
      {const open = $derived(album === chosen)}
      <div class={["disc", { open }]} ontransitionend={(e) => open && e.propertyName === "flex-basis" && e.currentTarget.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" })}>
        {#if open}
          <a href={link(album)} aria-label="Ouvrir l'album {album.name}" {@attach (node) => node.scrollIntoView({ block: "nearest", inline: "nearest" })}><Cover src={album.cover} name={album.name} /></a>
        {:else}
          {const [background, color] = $derived(spine(album))}
          <button class="spine" aria-expanded="false" style:background style:color onclick={() => (openKey = album.key)}>
            <span class="text"><b class="clip">{album.name}</b><span class="clip by">{album.subtitle}</span></span>
            {#if album.cover && !colors.has(album.cover)}
              <img src={convertFileSrc(album.cover)} crossorigin="anonymous" alt="" loading="lazy" onload={(e) => sample(album.cover!, e.currentTarget as HTMLImageElement)} />
            {/if}
          </button>
        {/if}
      </div>
    {/each}
  </div>
  <div class="chosen">
    <button class="listen" onclick={() => player.play(chosen.tracks, 0)} aria-label="Lire {chosen.name}"><svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l13 8-13 8z" /></svg></button>
    {#key chosen.key}<div class="fresh"><h2 class="clip">{chosen.name}</h2><p class="clip">{chosen.subtitle}, {summary(chosen.tracks)}</p></div>{/key}
    <a class="pill" href={link(chosen)}>Voir les titres</a>
  </div>
{:else}
  <p class="muted">Aucun album : tes titres n'ont pas de nom d'album dans leurs tags.</p>
{/if}

<style>
  .sorts { font-size: 13px; }
  .shelf { --side: max(240px, min(600px, 42vw, calc(100vh - 340px))); display: flex; gap: 4px; height: var(--side); overflow-x: auto; scrollbar-width: none; }
  /* L'album ouvert s'élargit pendant que l'autre se referme. */
  .disc { flex: 1 1 0px; min-width: 44px; max-width: 120px; overflow: hidden; transition: flex 0.45s cubic-bezier(0.3, 0, 0.1, 1), max-width 0.45s cubic-bezier(0.3, 0, 0.1, 1); }
  .open { flex: 0 0 var(--side); max-width: var(--side); }
  .open a { display: block; width: var(--side); }
  .spine { position: relative; display: block; width: 100%; height: 100%; }
  .spine:hover:enabled { filter: brightness(1.12); }
  .spine:focus-visible { outline-offset: -4px; }
  .text { position: absolute; inset: 0; margin: auto; writing-mode: vertical-rl; display: flex; justify-content: space-between; gap: 16px; padding: 20px 0; line-height: 1.2; width: fit-content; }
  .text b { font-size: 20px; flex: 0 1 auto; min-height: 0; }
  .by { flex: 0 1 auto; min-height: 0; max-height: 45%; }
  img { position: absolute; width: 16px; height: 16px; opacity: 0; }
  .chosen { display: flex; align-items: center; gap: 20px; padding-top: 16px; }
  .chosen div { flex: 1; min-width: 0; }
  .listen { display: grid; place-items: center; width: 52px; height: 52px; flex: none; border-radius: 50%; background: var(--accent); color: var(--bg); }
  .listen:hover:enabled { background: var(--accent-soft); color: var(--bg); }
  h2 { font-size: 20px; line-height: 26px; }
  p { color: var(--soft); }
</style>
