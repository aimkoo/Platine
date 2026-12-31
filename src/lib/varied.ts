import type { Track } from "./library.svelte.ts";
import type { Video } from "./youtube.svelte.ts";

type Song = Pick<Video, "id" | "title" | "channel">;

const words = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** « Artiste, Autre - Titre », « Artiste: Titre » ou « ARTISTE // TITRE » : le premier artiste nommé. */
const LEAD = /^(.+?)(?:\s[-–—|~]\s|:\s|\s*\/\/)/;
const GUEST = /\s*[,&+/]\s*|\s+(?:feat|ft|x|et|avec)\b/i;

/** YouTube ne donne pas l'artiste : la chaîne et le début du titre en tiennent lieu. */
export function artistsOf({ title, channel }: Song): string[] {
  const owner = words((channel ?? "").replace(/VEVO$| - Topic$|\bofficie(?:l|lle)\b|\bofficial\b/gi, ""));
  const lead = words(LEAD.exec(title)?.[1].split(GUEST)[0] ?? "");
  return [...new Set([owner, lead])].filter(Boolean);
}

/** Titres de l'artiste le plus écouté, sauf `except`. Sans écoute, de celui qui a le plus de titres. */
export function topArtist<T extends Pick<Track, "youtubeId" | "albumArtist" | "playCount">>(tracks: T[], except?: string): T[] {
  const groups = Map.groupBy(tracks.filter((t) => t.youtubeId && t.albumArtist !== except), (t) => t.albumArtist);
  const plays = (group: T[]) => group.reduce((sum, t) => sum + t.playCount, 0);
  const [top] = [...groups.values()].sort((a, b) => plays(b) - plays(a) || b.length - a.length);
  return top?.toSorted((a, b) => b.playCount - a.playCount) ?? [];
}

/** Un élément de chaque liste à tour de rôle. */
export const interleave = <T>(lists: T[][]): T[] =>
  Array.from({ length: Math.max(0, ...lists.map((list) => list.length)) }, (_, i) => lists.flatMap((list) => list.slice(i, i + 1))).flat();

/**
 * Un seul titre par artiste, sans celui de `seed`, même en invité, ni celui que nomme `query`. Garde l'ordre de YouTube, et la mémoire d'un
 * appel à l'autre : plusieurs listes peuvent se suivre.
 */
export function onePerArtist(seed: Song | undefined, known: Set<string | null>, query = "") {
  const compact = (name: string) => name.replaceAll(" ", "");
  const banned = seed ? artistsOf(seed) : [];
  const seen = new Set(banned.map(compact));
  const ids = new Set(known);
  const asked = ` ${words(query)} `;
  return <T extends Song>(songs: T[]): T[] =>
    songs.filter((song) => {
      const names = artistsOf(song);
      if (names.some((name) => name.length > 1 && asked.includes(` ${name} `))) return false;
      const artists = names.map(compact);
      const title = ` ${words(song.title)} `;
      if (ids.has(song.id) || artists.some((name) => seen.has(name))) return false;
      // Une seule lettre (« M ») se trouverait dans « I'm » et tant d'autres.
      if (banned.some((name) => name.length > 1 && title.includes(` ${name} `))) return false;
      ids.add(song.id);
      for (const name of artists) seen.add(name);
      return true;
    });
}
