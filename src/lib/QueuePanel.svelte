<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { library } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";

  // ponytail: 200 places affichées, passer à une liste virtuelle si on veut tout faire défiler.
  const LIMIT = 200;
  const first = $derived(player.queue.index + 1);
  const upcoming = $derived(player.queue.entries.slice(first, first + LIMIT));
  const hidden = $derived(Math.max(0, player.queue.entries.length - first - LIMIT));
</script>

{#if player.current}
  <section aria-label="File d'attente">
    <h2>{player.mixing ? "Mix sans fin" : "À suivre"}</h2>
    <ol>
      {#each upcoming as entry, i (entry)}
        {const track = $derived(library.byId.get(entry.id))}
        {#if track}
          <li>
            <button class="row" onclick={() => player.jump(first + i)} aria-label="Lire {track.title}">
              <span class="clip name">{track.title}</span><small class="clip muted">{track.artist || "Artiste inconnu"}</small>
            </button>
            <button class="icon" onclick={() => player.drop((e) => e === entry)} title="Retirer" aria-label="Retirer de la file : {track.title}"><X size={16} /></button>
          </li>
        {:else}<li></li>{/if}
      {:else}
        <li class="muted">La file est terminée.</li>
      {/each}
    </ol>
    {#if hidden}<small class="muted">et {hidden} autres</small>{/if}
  </section>
{/if}

<style>
  section { display: flex; flex-direction: column; min-height: 0; padding-top: 32px; }
  h2 { font-size: 14px; line-height: 20px; margin-bottom: 6px; }
  ol { min-height: 0; margin-right: -12px; padding-right: 4px; overflow-y: auto; scrollbar-width: none; mask-image: linear-gradient(#000 calc(100% - 20px), transparent); }
  li { display: flex; align-items: center; min-height: 46px; }
  .row { display: grid; flex: 1; min-width: 0; }
  .icon { display: none; width: 32px; }
  li:hover .icon, li:focus-within .icon { display: grid; }
</style>
