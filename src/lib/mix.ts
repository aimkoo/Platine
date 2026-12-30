import type { Track } from "./library.svelte.ts";

type Listened = Pick<Track, "id" | "albumArtist" | "likedAt" | "playCount" | "lastPlayedAt">;

const DAY = 86400;

/** Plus le poids est grand, plus le titre a de chances de sortir. `now` en secondes. */
export function weight(track: Listened, now: number): number {
  const age = track.lastPlayedAt ? (now - track.lastPlayedAt) / DAY : Infinity;
  const fresh = age < 1 ? 0.1 : age < 7 ? 0.5 : 1;
  const known = track.playCount ? 1 + Math.log2(1 + track.playCount) / 2 : 1.5; // jamais écouté : à découvrir
  return known * fresh * (track.likedAt ? 3 : 1);
}

/**
 * Tire `count` titres pour prolonger la file. `queued` : ce qui y est déjà, dans l'ordre.
 * Aucun titre récent ne revient, et un artiste entendu dans les trois derniers titres devient rare.
 */
export function pickMix(tracks: Listened[], queued: number[], count: number, now: number, random = Math.random): number[] {
  const artists = new Map(tracks.map((t) => [t.id, t.albumArtist]));
  const order = [...queued];
  const picked: number[] = [];
  while (picked.length < count && tracks.length) {
    // Au plus la moitié de la bibliothèque est écartée : il reste toujours de quoi tirer.
    const recent = new Set(order.slice(-Math.min(200, Math.floor(tracks.length / 2)) || order.length));
    const last = order.slice(-3).map((id) => artists.get(id));
    const pool = tracks.filter((t) => !recent.has(t.id));
    const weights = pool.map((t) => weight(t, now) * (last.includes(t.albumArtist) ? 0.03 : 1));
    let left = random() * weights.reduce((sum, w) => sum + w, 0);
    const found = pool[weights.findIndex((w) => (left -= w) < 0)] ?? pool.at(-1);
    if (!found) break;
    picked.push(found.id);
    order.push(found.id);
  }
  return picked;
}
