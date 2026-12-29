<script lang="ts">
  import Play from "@lucide/svelte/icons/play";
  import Cover from "./Cover.svelte";
  import type { Group } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";

  let { groups, kind }: { groups: Group[]; kind: "album" | "artiste" | "playlist" } = $props();
</script>

<ul>
  {#each groups as group (group.key)}
    <li>
      <a href="#/{kind}/{encodeURIComponent(group.key)}">
        <Cover src={group.cover} name={group.name} round={kind === "artiste"} />
        <span class="clip name">{group.name}</span>
        <span class="clip muted">{group.subtitle}</span>
      </a>
      {#if group.tracks.length}
        <button onclick={() => player.play(group.tracks, 0)} aria-label="Lire {group.name}"><Play size={18} fill="currentColor" /></button>
      {/if}
    </li>
  {/each}
</ul>

<style>
  ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(156px, 1fr)); gap: 28px 20px; }
  li { position: relative; min-width: 0; }
  a { display: block; }
  .name { display: block; margin-top: 10px; font-weight: 600; }
  a:hover .name { text-decoration: underline; }
  .muted { display: block; font-size: 13px; }
  button {
    position: absolute; right: 10px; bottom: 54px; display: grid; place-items: center; width: 40px; height: 40px;
    border-radius: 50%; background: var(--text); color: var(--bg); opacity: 0; transition: opacity 0.12s, transform 0.12s;
  }
  li:hover button, button:focus-visible { opacity: 1; }
  button:hover { transform: scale(1.06); }
</style>
