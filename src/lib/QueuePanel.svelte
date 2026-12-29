<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import Cover from "./Cover.svelte";
  import { library } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";

  // ponytail: 200 places affichées, passer à une liste virtuelle si on veut tout faire défiler.
  const LIMIT = 200;
  const upcoming = $derived(player.queue.entries.slice(player.queue.index, player.queue.index + LIMIT));
  const hidden = $derived(Math.max(0, player.queue.entries.length - player.queue.index - LIMIT));
</script>

<aside aria-label="File d'attente">
  <h2>File d'attente</h2>
  {#if player.current}
    <ol>
      {#each upcoming as entry, i (entry)}
        {const track = $derived(library.byId.get(entry.id))}
        {#if track}
          <li class={{ current: i === 0 }}>
            <button class="row" onclick={() => (i === 0 ? player.toggle() : player.jump(player.queue.index + i))} aria-label="Lire {track.title}">
              <span class="art"><Cover src={track.cover} name={track.album || track.title} /></span>
              <span class="text"><span class="clip name">{track.title}</span><span class="clip muted">{track.artist || "Artiste inconnu"}</span></span>
            </button>
            {#if i > 0}
              <button class="icon" onclick={() => player.drop((e) => e === entry)} title="Retirer" aria-label="Retirer de la file : {track.title}"><X size={16} /></button>
            {/if}
          </li>
        {/if}
      {/each}
    </ol>
    {#if hidden}<p class="muted">et {hidden} autres titres</p>{/if}
  {:else}
    <p class="muted">Lance un titre : la suite apparaîtra ici.</p>
  {/if}
</aside>

<style>
  aside { grid-area: queue; width: 320px; padding: 24px 12px; overflow-y: auto; background: var(--surface); border-left: 1px solid var(--line); }
  h2, p { padding: 0 8px; margin-bottom: 14px; }
  li { display: flex; align-items: center; border-radius: var(--radius); padding: 6px 8px; }
  li:hover, li:focus-within { background: var(--raised); }
  .row { display: flex; align-items: center; gap: 12px; flex: 1; min-width: 0; text-align: left; }
  .art { width: 40px; flex: none; }
  .text { display: grid; min-width: 0; font-size: 13px; }
  .name { font-weight: 550; font-size: 14px; }
  .current { margin-bottom: 10px; }
  .current .name { color: var(--accent-soft); }
  li .icon { opacity: 0; }
  li:hover .icon, li:focus-within .icon { opacity: 1; }
</style>
