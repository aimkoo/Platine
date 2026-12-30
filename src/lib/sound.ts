import type { Track } from "./library.svelte.ts";

/** Volume perçu visé, en LUFS : celui des services de streaming. */
export const TARGET = -14;
export const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
/** Décibels par bande, dans l'ordre de `BANDS`. */
export const PRESETS: Record<string, number[]> = {
  Plat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Basses: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  Voix: [-4, -3, -2, 0, 2, 4, 4, 2, 0, -1],
  Aigus: [0, 0, 0, 0, 0, 0, 1, 3, 5, 6],
  Soirée: [5, 4, 2, 0, -2, -1, 0, 2, 4, 4],
};

const factor = (decibels: number) => 10 ** (decibels / 20);

/** Multiplicateur qui amène un titre au volume visé, sans jamais dépasser le maximum : la saturation s'entend. */
export function levelOf({ loudness, peak }: Pick<Track, "loudness" | "peak">): number {
  if (loudness === null || !peak) return 1;
  return Math.min(factor(TARGET - loudness), Math.max(1, 1 / peak));
}

/** Moitié d'un fondu à puissance constante : à mi-chemin, les deux titres sont à 71 %, pas à 50 %. */
export const fadeCurve = (rising: boolean) =>
  Float32Array.from({ length: 65 }, (_, i) => Math.sin(((rising ? i : 64 - i) / 64) * (Math.PI / 2)));
