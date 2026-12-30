<script lang="ts">
  import Heart from "@lucide/svelte/icons/heart";
  import Moon from "@lucide/svelte/icons/moon";
  import Repeat from "@lucide/svelte/icons/repeat";
  import Repeat1 from "@lucide/svelte/icons/repeat-1";
  import Shuffle from "@lucide/svelte/icons/shuffle";
  import Volume2 from "@lucide/svelte/icons/volume-2";
  import VolumeX from "@lucide/svelte/icons/volume-x";
  import Cover from "./Cover.svelte";
  import { heart } from "./fx.ts";
  import { artistKey, formatTime, library } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";

  let { full }: { full: boolean } = $props();

  const REPEAT = { off: "Répétition désactivée", all: "Répéter la file", one: "Répéter le titre" };
  const HEIGHT = 44;
  const track = $derived(player.current);
  const level = $derived(player.muted ? 0 : player.volume);
  // Pas encore mesuré : une ligne basse en attendant la vraie forme d'onde.
  const wave = $derived((track && library.soundOf(track).wave) || "0".repeat(110));
  const bars = $derived(
    [...wave].map((c, i) => {
      const h = 3 + Math.round((parseInt(c, 36) / 35) * (HEIGHT - 5));
      return `M${i * 5} ${HEIGHT - h}h3v${h}h-3z`;
    }).join(""),
  );
  const played = $derived(Math.min(100, (player.position / (player.duration || 1)) * 100));
</script>

<footer aria-label="Lecteur" class="glass">
  <div class="now">
    {#if track}
      <a class="art" href="#/lecture" onclick={(e) => { if (full) { e.preventDefault(); history.back(); } }} aria-label={full ? "Quitter le plein écran" : "Afficher la pochette en grand"}><Cover src={track.cover} name={track.album || track.title} /></a>
      {#key track.id}
        <div class="text fresh">
          <div class="clip name">{track.title}</div>
          <a class="clip artist" href="#/artiste/{encodeURIComponent(artistKey(track))}">{track.artist || "Artiste inconnu"}</a>
        </div>
      {/key}
    {/if}
  </div>

  <div class="buttons">
    <button class="icon" disabled={!track} onclick={() => player.previous()} title="Précédent" aria-label="Précédent"><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M20 4v16L8 12zM4 4h3v16H4z" /></svg></button>
    <button class="main" disabled={!track} onclick={() => player.toggle()} aria-label={player.playing ? "Pause" : "Lire"}><svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d={player.playing ? "M6 4h4v16H6zM14 4h4v16h-4z" : "M7 4l13 8-13 8z"} /></svg></button>
    <button class="icon" disabled={!track} onclick={() => player.next()} title="Suivant" aria-label="Suivant"><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M4 4v16l12-8zM17 4h3v16h-3z" /></svg></button>
  </div>

  <div class="seek">
    <time>{formatTime(player.position)}</time>
    <div class="wave" style:--played="{played}%">
      {#each ["rest", "read"] as part}
        <svg class={part} viewBox="0 0 547 {HEIGHT}" preserveAspectRatio="none" aria-hidden="true"><path d={bars} fill="currentColor" /></svg>
      {/each}
      <input
        type="range" min="0" max={player.duration || 1} step="0.1" value={player.position} disabled={!track}
        oninput={(e) => player.seek(e.currentTarget.valueAsNumber)} aria-label="Position" aria-valuetext={formatTime(player.position)}
      />
    </div>
    <time>-{formatTime(Math.max(0, player.duration - player.position))}</time>
  </div>

  <div class="side">
    {#if player.sleep}
      <a class="icon sleep" href="#/reglages" title="Minuterie" aria-label="Minuterie : {player.sleep === 'end' ? 'fin du titre' : `${player.sleepMinutes} min`}"><Moon size={18} /><small>{player.sleep === "end" ? "fin" : player.sleepMinutes}</small></a>
    {/if}
    <button class={["icon", { on: player.shuffle }]} aria-pressed={player.shuffle} onclick={() => player.toggleShuffle()} title="Lecture aléatoire" aria-label="Lecture aléatoire"><Shuffle size={20} /></button>
    <button class={["icon", { on: player.repeat !== "off" }]} onclick={() => player.cycleRepeat()} title={REPEAT[player.repeat]} aria-label={REPEAT[player.repeat]}>
      {#if player.repeat === "one"}<Repeat1 size={20} />{:else}<Repeat size={20} />{/if}
    </button>
    <button class="icon" disabled={!track} aria-pressed={!!track?.likedAt} onclick={(e) => { if (!track) return; if (!track.likedAt) heart(e.currentTarget); library.toggleLike(track); }} title="Favori" aria-label="Favori : titre en cours"><Heart size={20} fill={track?.likedAt ? "currentColor" : "none"} /></button>
    <div class="sound">
    <button class="icon" onclick={() => player.toggleMute()} aria-pressed={player.muted} title="Muet" aria-label="Muet">
      {#if level === 0}<VolumeX size={20} />{:else}<Volume2 size={20} />{/if}
    </button>
    <input
      class="volume" type="range" min="0" max="1" step="0.01" value={level} style:--fill="{level * 100}%"
      oninput={(e) => player.setVolume(e.currentTarget.valueAsNumber)} aria-label="Volume"
    />
    </div>
  </div>
</footer>

<style>
  footer {
    position: absolute; inset: auto 16px 16px; z-index: 2; display: flex; align-items: center; gap: 18px;
    height: 76px; padding: 0 18px 0 10px; border-radius: 20px;
  }
  .now { display: flex; align-items: center; gap: 18px; flex: 0 1 258px; min-width: 150px; }
  .art { width: 56px; flex: none; }
  .text { display: grid; min-width: 0; }
  .name { font-weight: 700; }
  .artist { font-size: 12px; line-height: 18px; color: #e3dacc; }
  .buttons { display: flex; align-items: center; gap: 2px; flex: none; }
  .main { display: grid; place-items: center; width: 50px; height: 50px; border-radius: 50%; background: var(--accent); color: var(--bg); }
  .main:hover:enabled { background: var(--accent-soft); color: var(--bg); }
  .seek { display: flex; align-items: center; gap: 12px; flex: 1; min-width: 0; font-size: 12px; font-variant-numeric: tabular-nums; }
  .wave { position: relative; flex: 1; min-width: 0; height: 44px; }
  .wave svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .rest { opacity: 0.4; clip-path: inset(0 0 0 var(--played)); }
  .read { clip-path: inset(0 calc(100% - var(--played)) 0 0); }
  .wave input { position: absolute; inset: -6px 0; height: 56px; background: none; }
  .wave input::-webkit-slider-thumb { width: 3px; height: 56px; border-radius: 0; background: var(--accent); }
  .wave input:disabled { opacity: 0; }
  .side { display: flex; align-items: center; gap: 2px; flex: none; }
  .on { background: rgb(250 249 245 / 0.22); }
  .sleep { grid-auto-flow: column; gap: 5px; width: auto; padding: 0 8px; color: var(--accent-soft); }
  .sound { display: flex; align-items: center; }
  .volume { width: 84px; margin-left: 6px; }
  /* Fenêtre étroite : le curseur sort au-dessus du bouton au survol. */
  @media (max-width: 1180px) {
    .sound { position: relative; }
    .volume { position: absolute; right: -10px; bottom: 44px; width: 132px; height: 40px; padding: 0 14px; border-radius: 12px; background-color: var(--raised); background-size: calc(100% - 28px) 3px; opacity: 0; pointer-events: none; }
    .sound:hover .volume, .volume:focus-visible { opacity: 1; pointer-events: auto; }
  }
</style>
