<script lang="ts">
  import { onMount } from "svelte";
  import { library, plural } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";
  import { BANDS, PRESETS, TARGET } from "./sound.ts";
  import { updater } from "./update.svelte.ts";
  import { youtube } from "./youtube.svelte.ts";

  const RANGE = 12;
  const percent = (gain: number) => ((gain + RANGE) / (2 * RANGE)) * 100;
  const hertz = (band: number) => (band < 1000 ? `${band}` : `${band / 1000}k`);
  const size = (bytes: number) => (bytes < 1e9 ? `${Math.round(bytes / 1e6)} Mo` : `${(bytes / 1e9).toFixed(1).replace(".", ",")} Go`);

  onMount(() => void youtube.load());

  async function lighten(box: HTMLInputElement) {
    if (box.checked && !youtube.ready) await youtube.install();
    library.setLight(box.checked && !!youtube.ready);
    box.checked = library.light;
  }

  const signed = (gain: number) => (gain > 0 ? `+${gain}` : `${gain}`.replace("-", "−"));
</script>

<h1>Réglages</h1>

<section class="line">
  <div><h2 id="fade">Fondu enchaîné</h2><p>Le titre suivant commence pendant que l'autre s'efface.</p></div>
  <div class="control">
    <input type="range" min="0" max="12" step="1" value={player.fade} style:--fill="{(player.fade / 12) * 100}%" oninput={(e) => player.setFade(e.currentTarget.valueAsNumber)} aria-labelledby="fade" aria-valuetext={player.fade ? `${player.fade} secondes` : "aucun"} />
    <output>{player.fade ? `${player.fade} s` : "aucun"}</output>
  </div>
</section>

<section class="line">
  <div>
    <h2 id="normalize">Volume égal d'un titre à l'autre</h2>
    <p>Baisse les titres forts, monte les discrets sans les saturer. Cible : {signed(TARGET)} LUFS.
      {#if library.unmeasured}<br />Mesure en cours, reste {plural(library.unmeasured, "titre")}.{/if}</p>
  </div>
  <div class="control"><input type="checkbox" role="switch" checked={player.normalize} onchange={(e) => player.setNormalize(e.currentTarget.checked)} aria-labelledby="normalize" /></div>
</section>

<section class="line">
  <div>
    <h2 id="light">Alléger les MP3</h2>
    <p>Convertit tes MP3 lourds en Opus : deux fois moins de place, pour une différence presque impossible à entendre.
      Seules les copies de Platine changent, et pour de bon : garde tes fichiers d'origine.
      {#if youtube.installing}<br />Installation de l'outil de conversion, {size(youtube.installing.done)} sur {size(youtube.installing.total)}.
      {:else if youtube.ready === false}<br />Platine télécharge d'abord 145 Mo d'outils libres depuis GitHub, les mêmes que pour YouTube.
      {:else if library.lightening}<br />Conversion en cours, {plural(library.lightened, "titre")} converti{library.lightened > 1 ? "s" : ""}.{/if}
      {#if library.saved}<br />{size(library.saved)} gagnés.{/if}</p>
  </div>
  <div class="control"><input type="checkbox" role="switch" checked={library.light} disabled={!!youtube.installing} onchange={(e) => lighten(e.currentTarget)} aria-labelledby="light" /></div>
</section>

<section>
  <div class="heading">
    <h2>Égaliseur</h2>
    <div class="choices" role="group" aria-label="Préréglages">
      {#each Object.entries(PRESETS) as [name, gains]}
        <button aria-pressed={gains.every((gain, i) => gain === player.equalizer[i])} onclick={() => player.setEqualizer(gains)}>{name}</button>
      {/each}
    </div>
  </div>
  <div class="bands">
    {#each BANDS as band, i}
      {const gain = $derived(player.equalizer[i])}
      <label>
        <output>{signed(gain)}</output>
        <input
          type="range" min={-RANGE} max={RANGE} step="1" value={gain}
          style:--low="{Math.min(50, percent(gain))}%" style:--high="{Math.max(50, percent(gain))}%"
          oninput={(e) => player.setEqualizer(player.equalizer.with(i, e.currentTarget.valueAsNumber))}
          aria-label="{hertz(band)} hertz" aria-valuetext="{signed(gain)} décibels"
        />
        <small class="muted">{hertz(band)}</small>
      </label>
    {/each}
  </div>
</section>

<section class="line">
  <div>
    <h2>Minuterie</h2>
    <p>{player.sleep === "end" ? "La musique s'arrête à la fin du titre."
      : player.sleep ? `La musique s'arrête dans ${player.sleepMinutes} min, en douceur.`
      : "Arrête la musique toute seule. Platine reste ouvert."}</p>
  </div>
  <div class="choices" role="group" aria-label="Arrêter la musique">
    {#each [15, 30, 45, 60] as minutes}<button onclick={() => player.setSleep(minutes)}>{minutes} min</button>{/each}
    <button aria-pressed={player.sleep === "end"} onclick={() => player.setSleep("end")}>Fin du titre</button>
    {#if player.sleep}<button onclick={() => player.setSleep(null)}>Annuler</button>{/if}
  </div>
</section>

<section class="line">
  <div><h2>Version {updater.current}</h2><p>Les mises à jour se téléchargent seules et s'installent à la fermeture.</p></div>
  <div>
    {#if updater.ready}
      <button class="pill primary" disabled={updater.busy} onclick={() => updater.install()}>Installer la {updater.ready}</button>
    {:else}
      <button class="pill version" disabled={updater.busy} onclick={() => updater.check(true)}>Rechercher une mise à jour</button>
    {/if}
  </div>
</section>

<style>
  h1 { margin-bottom: 18px; }
  section { padding: 18px 0; border-top: 1px solid var(--raised); }
  .line, .heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 32px; }
  .line > div:first-child { flex: 1 1 300px; }
  p { margin-top: 2px; max-width: 62ch; font-size: 13px; color: var(--muted); }
  .control { display: flex; align-items: center; gap: 14px; }
  .control input[type="range"] { width: 220px; }
  .control output { width: 48px; text-align: right; }
  .bands { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 8px; margin-top: 12px; }
  label { display: grid; justify-items: center; gap: 6px; font-variant-numeric: tabular-nums; }
  /* Une barre par bande, depuis le zéro au milieu, comme la forme d'onde du lecteur. */
  .bands input {
    writing-mode: vertical-lr; direction: rtl; width: 100%; max-width: 56px; height: 168px;
    background:
      linear-gradient(to top, transparent var(--low), var(--text) var(--low) var(--high), transparent var(--high)),
      linear-gradient(to top, transparent calc(50% - 0.5px), var(--edge) calc(50% - 0.5px) calc(50% + 0.5px), transparent calc(50% + 0.5px)),
      var(--raised);
  }
  .bands input::-webkit-slider-thumb { width: 56px; height: 3px; border-radius: 0; background: var(--accent); }
  [role="switch"] { appearance: none; width: 48px; height: 26px; padding: 3px; border: 1px solid var(--edge); border-radius: 13px; cursor: pointer; }
  [role="switch"]::before { content: ""; display: block; width: 18px; height: 18px; border-radius: 50%; background: var(--muted); transition: translate 0.12s; }
  [role="switch"]:checked { background: var(--accent); border-color: var(--accent); }
  [role="switch"]:checked::before { translate: 22px; background: var(--bg); }
</style>
