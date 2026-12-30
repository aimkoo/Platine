<script lang="ts">
  import Download from "@lucide/svelte/icons/download";
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";
  import { youtube } from "./youtube.svelte.ts";

  let url = $state("");
  const megabytes = (bytes: number) => Math.round(bytes / 1e6);

  onMount(() => void youtube.load());

  function onsubmit(event: SubmitEvent) {
    event.preventDefault();
    if (!url.trim()) return;
    youtube.add(url.trim());
    url = "";
  }
</script>

<h1>Importer depuis YouTube</h1>

{#if youtube.ready}
  <form {onsubmit}>
    <input type="text" inputmode="url" bind:value={url} placeholder="Lien d'une vidéo ou d'une playlist" aria-label="Lien YouTube" spellcheck="false" />
    <button class="pill primary" disabled={!url.trim()}><Download size={18} />Ajouter en MP3</button>
  </form>
{:else if youtube.ready === false}
  <div class="setup">
    <p>Au premier import, Platine télécharge 145 Mo d'outils libres : yt-dlp, ffmpeg et QuickJS. Ils viennent de GitHub et leur empreinte est vérifiée.</p>
    {#if youtube.installing}
      {const { done, total } = $derived(youtube.installing)}
      <progress max={total} value={done} aria-label="Installation des outils"></progress>
      <p class="muted">{done >= total ? "Vérification…" : `${megabytes(done)} / ${megabytes(total)} Mo`}</p>
    {:else}
      <button class="pill primary" onclick={() => youtube.install()}><Download size={18} />Installer les outils</button>
    {/if}
  </div>
{/if}
<p class="muted note">YouTube interdit le téléchargement sans autorisation. Réserve-le à tes vidéos, aux contenus libres ou à ceux dont tu as l'accord.</p>

<ul>
  {#each youtube.jobs as job}
    <li>
      <div>
        <p class="clip name">{job.title}</p>
        <p class={["detail", { failed: job.state === "failed" }]}>{job.detail}</p>
        {#if job.state === "running"}
          <progress max="100" value={job.percent > 0 && job.percent < 100 ? job.percent : undefined} aria-label="Progression"></progress>
        {/if}
      </div>
      <button class="icon" onclick={() => youtube.cancel(job)} aria-label={job.state === "running" ? `Annuler : ${job.title}` : `Retirer de la liste : ${job.title}`}><X size={18} /></button>
    </li>
  {/each}
</ul>

<style>
  form { display: flex; gap: 10px; margin-top: 18px; }
  input { flex: 1; }
  form .pill { flex: none; }
  .setup { display: grid; justify-items: start; gap: 14px; margin-top: 18px; max-width: 70ch; }
  .note { max-width: 80ch; margin: 14px 0 28px; font-size: 12px; }
  progress { max-width: 420px; }
  li { display: flex; align-items: center; gap: 16px; padding: 12px 0; border-top: 1px solid var(--raised); }
  li div { flex: 1; min-width: 0; }
  li progress { margin-top: 8px; }
  .name { font-weight: 700; }
  .detail { font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
  .failed { color: var(--accent-soft); }
</style>
