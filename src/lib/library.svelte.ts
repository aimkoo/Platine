import { Channel, invoke } from "@tauri-apps/api/core";
import { notify } from "./toast.svelte.ts";

export interface Track {
  id: number;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  discNo: number | null;
  trackNo: number | null;
  durationMs: number;
  addedAt: number;
  path: string;
  cover: string | null;
}

/** Album ou artiste : un ensemble de titres présenté sous une même pochette. */
export interface Group {
  key: string;
  name: string;
  subtitle: string;
  cover: string | null;
  tracks: Track[];
}

interface ImportReport {
  added: number;
  duplicates: number;
  failed: { file: string; error: string }[];
}

const { compare } = new Intl.Collator("fr", { sensitivity: "base", numeric: true });
export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

function group(tracks: Track[], keyOf: (t: Track) => string, describe: (first: Track, all: Track[]) => [string, string]) {
  return [...Map.groupBy(tracks, keyOf)]
    .map(([key, list]): Group => {
      const [name, subtitle] = describe(list[0], list);
      return { key, name, subtitle, cover: list.find((t) => t.cover)?.cover ?? null, tracks: list };
    })
    .sort((a, b) => compare(a.name, b.name));
}

class Library {
  tracks = $state.raw<Track[]>([]);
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

  async load() {
    try {
      this.tracks = await invoke<Track[]>("list_tracks");
    } catch (e) {
      notify(`Bibliothèque illisible : ${e}`);
    }
    this.loaded = true;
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
  }
}

export const artistKey = (t: Track) => t.albumArtist.toLocaleLowerCase("fr");
export const albumKey = (t: Track) => `${artistKey(t)}|${t.album.toLocaleLowerCase("fr")}`;

export function formatTime(seconds: number): string {
  const s = Math.floor(seconds || 0);
  const [h, m, rest] = [Math.floor(s / 3600), Math.floor(s / 60) % 60, String(s % 60).padStart(2, "0")];
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
}

export const library = new Library();
