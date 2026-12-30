<script module lang="ts">
  import type { Tags, Track } from "./library.svelte.ts";

  let dialog = $state<HTMLDialogElement>();
  let track = $state.raw<Track>();
  let tags = $state<Tags>({ title: "", artist: "", album: "", albumArtist: "", discNo: null, trackNo: null, cover: null });
  let error = $state("");

  export function editTags(chosen: Track) {
    const { title, artist, album, albumArtist, discNo, trackNo } = chosen;
    track = chosen;
    tags = { title, artist, album, albumArtist, discNo, trackNo, cover: null };
    error = "";
    dialog?.showModal();
  }
</script>

<script lang="ts">
  import { open } from "@tauri-apps/plugin-dialog";
  import Cover from "./Cover.svelte";
  import { library } from "./library.svelte.ts";
  import { player } from "./player.svelte.ts";

  let saving = $state(false);

  async function pickCover() {
    const file = await open({ filters: [{ name: "Image JPEG ou PNG", extensions: ["jpg", "jpeg", "png"] }] });
    if (file) tags.cover = file;
  }

  async function onsubmit(event: SubmitEvent) {
    event.preventDefault();
    if (!track) return;
    saving = true;
    try {
      await library.edit(track.id, $state.snapshot(tags));
      player.refresh(track.id);
      dialog?.close();
    } catch (e) {
      error = `Enregistrement impossible : ${e}`;
    }
    saving = false;
  }
</script>

<dialog bind:this={dialog} aria-labelledby="tags">
  <form {onsubmit}>
    <h2 id="tags">Modifier les tags</h2>
    <div class="fields">
      <button type="button" class="art" onclick={pickCover} title="Changer la pochette" aria-label="Changer la pochette">
        <Cover src={tags.cover ?? track?.cover} name={tags.album || tags.title} /><span>Changer</span>
      </button>
      <label class="wide">Titre<input bind:value={tags.title} required pattern=".*\S.*" /></label>
      <label class="wide">Artiste<input bind:value={tags.artist} /></label>
      <label class="full">Album<input bind:value={tags.album} /></label>
      <label class="full">Artiste de l'album<input bind:value={tags.albumArtist} placeholder={tags.artist} /></label>
      <label>Piste<input type="number" min="1" max="999" bind:value={tags.trackNo} /></label>
      <label>Disque<input type="number" min="1" max="99" bind:value={tags.discNo} /></label>
    </div>
    <p class={{ error }}>{error || "Ton fichier d'origine n'est pas modifié, seulement la copie de Platine."}</p>
    <div class="buttons">
      <button type="button" class="pill" onclick={() => dialog?.close()}>Annuler</button>
      <button class="pill primary" disabled={saving}>Enregistrer</button>
    </div>
  </form>
</dialog>

<style>
  dialog { margin: auto; width: min(560px, calc(100vw - 48px)); padding: 24px; border: 1px solid var(--edge); border-radius: 20px; background: var(--bg); color: var(--text); }
  dialog::backdrop { background: rgb(20 20 19 / 0.7); }
  .fields { display: grid; grid-template-columns: 124px 1fr 1fr; gap: 14px 16px; margin: 18px 0; }
  .art { grid-row: span 2; position: relative; align-self: start; }
  .art span { position: absolute; inset: auto 0 0; padding: 5px; font-size: 12px; text-align: center; background: rgb(20 20 19 / 0.8); }
  .wide { grid-column: span 2; }
  .full { grid-column: 1 / -1; }
  label { display: grid; gap: 5px; font-size: 12px; color: var(--muted); }
  label:nth-last-child(2) { grid-column: 1 / 2; }
  input { width: 100%; font-size: 14px; color: var(--text); }
  p { font-size: 12px; color: var(--muted); }
  p.error { color: var(--accent-soft); }
  .buttons { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
</style>
