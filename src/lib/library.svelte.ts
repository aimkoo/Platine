import { Channel, invoke } from "@tauri-apps/api/core";
import { SvelteMap } from "svelte/reactivity";
import { notify } from "./toast.svelte.ts";

/** Mesures d'un titre. Tout est `null` tant qu'il attend son tour. */
export interface Sound {
  loudness: number | null;
  peak: number | null;
  /** Hauteurs de la forme d'onde, en base 36. */
  wave: string | null;
}

export interface Track extends Sound {
  id: number;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  discNo: number | null;
  trackNo: number | null;
  durationMs: number;
  addedAt: number;
  likedAt: number | null;
  playCount: number;
  lastPlayedAt: number | null;
  youtubeId: string | null;
  path: string;
  cover: string | null;
}

/** MP3 remplacé par un fichier Opus. `saved` : octets gagnés. */
interface Lightened {
  id: number;
  path: string;
  saved: number;
}

export interface Playlist {
  id: number;
  name: string;
  trackIds: number[];
}

/** `cover` : chemin d'une nouvelle image, ou `null` pour garder la pochette. */
export type Tags = Pick<Track, "title" | "artist" | "album" | "albumArtist" | "discNo" | "trackNo" | "cover">;

/** Album, artiste ou playlist : un ensemble de titres présenté sous une même pochette. */
export interface Group {
  key: string;
  name: string;
  subtitle: string;
  cover: string | null;
  /** Ajout le plus récent. */
  addedAt: number;
  tracks: Track[];
}

interface ImportReport {
  added: number;
  duplicates: number;
  failed: { file: string; error: string }[];
}

export const NEW_PLAYLIST = "Nouvelle playlist";
export const { compare } = new Intl.Collator("fr", { sensitivity: "base", numeric: true });
const now = () => Math.floor(Date.now() / 1000);
export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
const latest = (tracks: Track[]) => tracks.reduce((max, t) => Math.max(max, t.addedAt), 0);

/** « 7 titres, 27 min » */
export function summary(tracks: Track[]): string {
  const minutes = Math.round(tracks.reduce((sum, t) => sum + t.durationMs, 0) / 60_000);
  const length = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
  return `${plural(tracks.length, "titre")}, ${length}`;
}

function group(tracks: Track[], keyOf: (t: Track) => string, describe: (first: Track, all: Track[]) => [string, string]) {
  return [...Map.groupBy(tracks, keyOf)]
    .map(([key, list]): Group => {
      const [name, subtitle] = describe(list[0], list);
      return { key, name, subtitle, cover: list.find((t) => t.cover)?.cover ?? null, addedAt: latest(list), tracks: list };
    })
    .sort((a, b) => compare(a.name, b.name));
}

class Library {
  tracks = $state.raw<Track[]>([]);
  playlists = $state.raw<Playlist[]>([]);
  loaded = $state(false);
  importing = $state<{ done: number; total: number } | null>(null);

  byId = $derived(new Map(this.tracks.map((t) => [t.id, t])));
  #sorted = $derived(
    this.tracks.toSorted(
      (a, b) =>
        compare(a.album, b.album) ||
        (a.discNo ?? 1) - (b.discNo ?? 1) ||
        (a.trackNo ?? 0) - (b.trackNo ?? 0) ||
        compare(a.title, b.title),
    ),
  );
  albums = $derived(
    group(
      this.#sorted.filter((t) => t.album),
      albumKey,
      (first) => [first.album, first.albumArtist || "Artiste inconnu"],
    ),
  );
  artists = $derived(
    group(this.#sorted, artistKey, (first, all) => [first.albumArtist || "Artiste inconnu", plural(all.length, "titre")]),
  );

  favorites = $derived(this.tracks.filter((t) => t.likedAt).toSorted((a, b) => b.likedAt! - a.likedAt!));
  history = $derived(this.tracks.filter((t) => t.lastPlayedAt).toSorted((a, b) => b.lastPlayedAt! - a.lastPlayedAt!));
  playlistGroups = $derived(
    this.playlists
      .map(({ id, name, trackIds }): Group => {
        const tracks = trackIds.flatMap((track) => this.byId.get(track) ?? []);
        const cover = tracks.find((t) => t.cover)?.cover ?? null;
        return { key: String(id), name, subtitle: plural(tracks.length, "titre"), cover, addedAt: latest(tracks), tracks };
      })
      .sort((a, b) => compare(a.name, b.name)),
  );
  #saving: Promise<unknown> = Promise.resolve();

  // À part des titres : les remplacer à chaque mesure recalculerait albums et artistes.
  #measured = new SvelteMap<number, Sound>();
  #measuring = false;
  /** Titre à mesurer avant les autres. */
  wanted: number | null = null;
  unmeasured = $derived(Math.max(0, this.tracks.filter((t) => t.wave === null).length - this.#measured.size));

  /** Convertir en Opus les MP3 lourds de la bibliothèque. */
  light = $state(localStorage.light === "true");
  /** Titres convertis depuis que l'app est ouverte. */
  lightened = $state(0);
  /** Octets gagnés depuis toujours. */
  saved = $state(Number(localStorage.saved ?? 0));
  lightening = $state(false);

  async load() {
    this.#measured.clear();
    try {
      [this.tracks, this.playlists] = await Promise.all([
        invoke<Track[]>("list_tracks"),
        invoke<Playlist[]>("list_playlists"),
      ]);
    } catch (e) {
      notify(`Bibliothèque illisible : ${e}`);
    }
    this.loaded = true;
    this.#measure();
    this.#lighten();
  }

  setLight(on: boolean) {
    this.light = on;
    localStorage.light = on;
    this.#lighten();
  }

  soundOf(track: Track): Sound {
    return this.#measured.get(track.id) ?? track;
  }

  /** Mesure en arrière-plan les titres qui ne l'ont pas été, un à la fois. */
  async #measure() {
    if (this.#measuring) return;
    this.#measuring = true;
    try {
      let found: (Sound & { id: number }) | null;
      while ((found = await invoke("measure_next", { first: this.wanted }))) this.#measured.set(found.id, found);
    } catch (e) {
      console.warn("Mesure du volume :", e);
    } finally {
      this.#measuring = false;
    }
  }

  /** Convertit en arrière-plan, un titre à la fois. Un import en cours de route est vu aussi : ses numéros sont plus grands. */
  async #lighten() {
    if (this.lightening || !this.light) return;
    this.lightening = true;
    try {
      let after = 0;
      let done: Lightened | null;
      while (this.light && (done = await invoke<Lightened | null>("lighten_next", { after, playing: this.wanted }))) {
        after = done.id;
        // Changé sur place : recalculer albums et artistes à chaque titre ferait sauter des images.
        const track = this.byId.get(done.id);
        if (track) track.path = done.path;
        this.lightened++;
        this.saved += done.saved;
        localStorage.saved = this.saved;
      }
    } catch (e) {
      notify(`Conversion interrompue : ${e}`);
    } finally {
      this.lightening = false;
    }
  }

  async search(query: string): Promise<Track[]> {
    const ids = await invoke<number[]>("search_tracks", { query });
    return ids.flatMap((id) => this.byId.get(id) ?? []);
  }

  async importPaths(paths: string[]) {
    if (this.importing) return notify("Un import est déjà en cours.");
    this.importing = { done: 0, total: 0 };
    try {
      const progress = new Channel<{ done: number; total: number }>();
      progress.onmessage = (p) => {
        if (this.importing) this.importing = p;
      };
      const { added, duplicates, failed } = await invoke<ImportReport>("import_paths", { paths, progress });
      await this.load();
      const parts = [
        added && `${plural(added, "titre")} ajouté${added > 1 ? "s" : ""}`,
        duplicates && `${duplicates} déjà dans la bibliothèque`,
        failed.length && `${plural(failed.length, "fichier")} illisible${failed.length > 1 ? "s" : ""} (${failed.slice(0, 3).map((f) => f.file.split(/[\\/]/).pop()).join(", ")}${failed.length > 3 ? "…" : ""})`,
      ].filter(Boolean);
      notify(parts.length ? parts.join(" · ") : "Aucun MP3 trouvé.");
    } catch (e) {
      notify(`Import interrompu : ${e}`);
    } finally {
      this.importing = null;
    }
  }

  async remove(track: Track) {
    await invoke("delete_track", { id: track.id });
    this.tracks = this.tracks.filter((t) => t.id !== track.id);
    this.playlists = this.playlists.map((p) => ({ ...p, trackIds: p.trackIds.filter((id) => id !== track.id) }));
  }

  async edit(id: number, tags: Tags) {
    await invoke("edit_track", { id, tags });
    await this.load();
  }

  #patch(id: number, change: Partial<Track>) {
    this.tracks = this.tracks.map((t) => (t.id === id ? { ...t, ...change } : t));
  }

  async toggleLike({ id, likedAt }: Track) {
    try {
      await invoke("set_liked", { id, liked: !likedAt });
      this.#patch(id, { likedAt: likedAt ? null : now() });
    } catch (e) {
      notify(`Favori non enregistré : ${e}`);
    }
  }

  async recordPlay({ id, playCount }: Track) {
    try {
      await invoke("record_play", { id });
      this.#patch(id, { playCount: playCount + 1, lastPlayedAt: now() });
    } catch (e) {
      console.warn("Historique :", e);
    }
  }

  /** Affiche tout de suite, puis enregistre dans l'ordre des demandes. Rend `false` en cas d'échec. */
  async savePlaylist(playlist: Playlist): Promise<boolean> {
    this.playlists = this.playlists.map((p) => (p.id === playlist.id ? playlist : p));
    const saved = this.#saving.then(() => invoke("save_playlist", { ...playlist }));
    this.#saving = saved.catch(() => {});
    try {
      await saved;
      return true;
    } catch (e) {
      notify(`Playlist non enregistrée : ${e}`);
      await this.load();
      return false;
    }
  }

  /** Crée une playlist puis ouvre sa page, où son nom est prêt à être changé. */
  async createPlaylist(trackIds: number[] = []) {
    try {
      const id = await invoke<number>("save_playlist", { id: null, name: NEW_PLAYLIST, trackIds });
      this.playlists = [...this.playlists, { id, name: NEW_PLAYLIST, trackIds }];
      location.hash = `#/playlist/${id}`;
    } catch (e) {
      notify(`Création impossible : ${e}`);
    }
  }

  async deletePlaylist(id: number) {
    try {
      await invoke("delete_playlist", { id });
      this.playlists = this.playlists.filter((p) => p.id !== id);
    } catch (e) {
      notify(`Suppression impossible : ${e}`);
    }
  }
}

export const artistKey = (t: Pick<Track, "albumArtist">) => t.albumArtist.toLocaleLowerCase("fr");
export const albumKey = (t: Pick<Track, "album" | "albumArtist">) => `${artistKey(t)}|${t.album.toLocaleLowerCase("fr")}`;

export function formatTime(seconds: number): string {
  const s = Math.floor(seconds || 0);
  const [h, m, rest] = [Math.floor(s / 3600), Math.floor(s / 60) % 60, String(s % 60).padStart(2, "0")];
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
}

const relative = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });

export function timeAgo(timestamp: number): string {
  const elapsed = now() - timestamp;
  if (elapsed < 60) return "à l'instant";
  if (elapsed < 3600) return relative.format(-Math.floor(elapsed / 60), "minute");
  if (elapsed < 86400) return relative.format(-Math.floor(elapsed / 3600), "hour");
  return relative.format(-Math.floor(elapsed / 86400), "day");
}

export const library = new Library();
