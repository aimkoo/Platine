<script module lang="ts">
  // Gardés d'une visite à l'autre.
  let query = $state("");
  let seed = $state(1);
</script>

<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { library, plural, type Track } from "./library.svelte.ts";
  import { notify } from "./toast.svelte.ts";
  import TrackList from "./TrackList.svelte";
  import { youtube } from "./youtube.svelte.ts";

  const MONTH = 30 * 86400;
  /** Ordre au hasard, mais stable tant que la commande n'est pas relancée. */
  const dice = (t: Track) => Math.abs(Math.sin((t.id + 1) * 78.233 * seed) * 43758.5453) % 1;
  const COMMANDS: { name: string; help: string; title: string; run: (all: Track[]) => Track[] }[] = [
    { name: "/hasard", help: "cinq titres au hasard", title: "Cinq titres au hasard", run: (all) => all.toSorted((a, b) => dice(a) - dice(b)).slice(0, 5) },
    { name: "/jamais", help: "pas encore écoutés", title: "Jamais écoutés", run: (all) => all.filter((t) => !t.playCount) },
    { name: "/souvent", help: "les plus écoutés", title: "Les plus écoutés", run: (all) => all.filter((t) => t.playCount).sort((a, b) => b.playCount - a.playCount).slice(0, 50) },
    { name: "/oubliés", help: "rien depuis un mois", title: "Pas entendus depuis un mois", run: (all) => all.filter((t) => t.lastPlayedAt && t.lastPlayedAt < Date.now() / 1000 - MONTH) },
  ];
  youtube.load();

  const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

  const asked = $derived(plain(query));
  const command = $derived(COMMANDS.find((c) => plain(c.name) === asked));
  let found = $state.raw<Track[]>([]);

  $effect(() => {
    const wanted = query;
    library.tracks; // un import ou une suppression relance la recherche
    youtube.suggest(asked.startsWith("/") ? "" : wanted);
    if (!asked || asked.startsWith("/")) return;
    library.search(wanted).then(
      (tracks) => wanted === query && (found = tracks),
      (e) => notify(`Recherche impossible : ${e}`),
    );
  });

  const [title, tracks] = $derived.by((): [string, Track[]] => {
    if (!asked) return ["Tous les titres", library.tracks];
    if (command) return [command.title, command.run(library.tracks)];
    if (asked.startsWith("/")) return [`Commande inconnue : ${query.trim()}`, []];
    return [found.length ? `${plural(found.length, "titre")} pour « ${query.trim()} »` : `Rien pour « ${query.trim()} »`, found];
  });
</script>

<label class="prompt">
  <b aria-hidden="true">&gt;</b>
  <input type="search" bind:value={query} placeholder="titre, artiste, album, /hasard" aria-label="Titre, artiste, album ou commande" autocomplete="off" spellcheck="false" {@attach (input) => input.focus()} />
  {#if query}<button class="icon" onclick={() => (query = "")} aria-label="Effacer"><X size={18} /></button>{/if}
</label>
<div class="commands" role="group" aria-label="Commandes">
  {#each COMMANDS as { name, help }}
    <button aria-pressed={command?.name === name} onclick={() => { query = name; seed++; }}><b>{name}</b><small class="muted">{help}</small></button>
  {/each}
</div>
<section aria-live="polite">
  <h2>{title}</h2>
  {#if tracks.length}<TrackList {tracks} />{:else if command}<p class="muted">Aucun titre pour l'instant.</p>{/if}
  {#if asked && !asked.startsWith("/")}
    <div class="ideas">
      <a class="pill" href="#/youtube" onclick={() => youtube.search(query.trim())}>Chercher sur YouTube</a>
      {#each youtube.ideas.slice(0, 6) as idea (idea)}<a class="pill idea" href="#/youtube" onclick={() => youtube.search(idea)}><span class="clip">{idea}</span></a>{/each}
    </div>
  {/if}
</section>

<style>
  .commands { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(170px, 100%), 1fr)); gap: 8px; padding-top: 10px; }
  .commands button { height: 58px; padding: 0 16px; border-radius: var(--radius); }
  .commands [aria-pressed="true"] { background: var(--raised); }
  .commands b, .commands small { display: block; }
  section { padding-top: 22px; }
  h2 { margin-bottom: 6px; }
  .ideas { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
  .idea { max-width: 100%; border-color: transparent; background: var(--raised); }
</style>
