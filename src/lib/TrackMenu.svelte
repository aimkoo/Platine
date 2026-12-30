<script module lang="ts">
  import { tick } from "svelte";
  import type { Playlist, Track } from "./library.svelte.ts";

  let target = $state.raw<{ track: Track; playlist?: Playlist }>();
  let menu = $state<HTMLElement>();

  /** Un seul menu pour toute l'app, ouvert sous la souris, ou sous le bouton au clavier. */
  export async function openMenu(event: MouseEvent, track: Track, playlist?: Playlist) {
    event.preventDefault();
    const box = (event.currentTarget as Element).getBoundingClientRect();
    const [x, y] = event.clientX || event.clientY ? [event.clientX, event.clientY] : [box.left, box.bottom];
    target = { track, playlist };
    await tick();
    if (!menu) return;
    menu.showPopover();
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`;
    menu.querySelector("button")?.focus();
  }
</script>

<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import ListEnd from "@lucide/svelte/icons/list-end";
  import ListMusic from "@lucide/svelte/icons/list-music";
  import ListStart from "@lucide/svelte/icons/list-start";
  import ListX from "@lucide/svelte/icons/list-x";
  import Pencil from "@lucide/svelte/icons/pencil";
  import Plus from "@lucide/svelte/icons/plus";
  import Trash from "@lucide/svelte/icons/trash-2";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { library } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";
  import { editTags } from "./TagEditor.svelte";
  import { notify } from "./toast.svelte.ts";

  async function erase(track: Track) {
    const sure = await ask(`« ${track.title} » sera retiré de Platine. Ton fichier d'origine n'est pas touché.`, {
      title: "Supprimer ce titre ?",
      kind: "warning",
      okLabel: "Supprimer",
      cancelLabel: "Annuler",
    });
    if (!sure) return;
    player.drop((entry) => entry.id === track.id);
    try {
      await library.remove(track);
    } catch (e) {
      notify(`Suppression impossible : ${e}`);
    }
  }

  async function addTo(playlist: Playlist, track: Track) {
    const saved = await library.savePlaylist({ ...playlist, trackIds: [...playlist.trackIds, track.id] });
    if (saved) notify(`Ajouté à « ${playlist.name} »`);
  }

  function onkeydown(event: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step || !menu) return;
    event.preventDefault();
    const buttons = [...menu.querySelectorAll<HTMLElement>("button:enabled")];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    buttons.at((at + step) % buttons.length)?.focus();
  }
</script>

<div popover="auto" role="menu" tabindex="-1" aria-label="Actions sur le titre" bind:this={menu} {onkeydown} onclick={() => menu?.hidePopover()}>
  {#if target}
    {const { track, playlist } = $derived(target)}
    <button role="menuitem" onclick={() => player.add(track, "next")}><ListStart size={18} />Lire ensuite</button>
    <button role="menuitem" onclick={() => player.add(track, "end")}><ListEnd size={18} />Ajouter à la file</button>
    <button role="menuitem" onclick={() => editTags(track)}><Pencil size={18} />Modifier les tags</button>
    {#if playlist}
      <button role="menuitem" onclick={() => library.savePlaylist({ ...playlist, trackIds: playlist.trackIds.filter((id) => id !== track.id) })}><ListX size={18} />Retirer de la playlist</button>
    {/if}
    <button role="menuitem" onclick={() => erase(track)}><Trash size={18} />Supprimer de Platine</button>
    <p class="muted">Ajouter à une playlist</p>
    <button role="menuitem" onclick={() => library.createPlaylist([track.id])}><Plus size={18} />Nouvelle playlist</button>
    {#each library.playlists as other (other.id)}
      {const inside = $derived(other.trackIds.includes(track.id))}
      <button role="menuitem" disabled={inside} onclick={() => addTo(other, track)}>
        {#if inside}<Check size={18} />{:else}<ListMusic size={18} />{/if}<span class="clip">{other.name}</span>
      </button>
    {/each}
  {/if}
</div>

<style>
  [popover] {
    position: fixed; inset: auto; width: 280px; max-height: min(480px, calc(100vh - 16px)); overflow-y: auto; padding: 6px;
    border: 1px solid var(--edge); border-radius: 12px; background: var(--raised); color: var(--text);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.35);
  }
  button { display: flex; align-items: center; gap: 12px; width: 100%; height: 38px; padding: 0 10px; border-radius: 6px; text-align: left; }
  button > :global(svg) { flex: none; }
  button:hover:enabled, button:focus-visible { background: #3d3d3a; outline: none; }
  p { margin-top: 6px; padding: 10px 10px 6px; border-top: 1px solid #3d3d3a; font-size: 12px; }
</style>
