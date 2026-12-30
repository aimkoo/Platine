import { convertFileSrc } from "@tauri-apps/api/core";

/** Pochette dessinée en pixels, toujours la même pour un même nom. Pour les titres sans image. */

const SIZE = 32;
/** Du plus sombre au plus clair. */
const PALETTES = [
  ["#0F1D30", "#1F3A5F", "#35618F", "#6A9BCC", "#EBCECE"],
  ["#141413", "#8F3F26", "#D97757", "#EBCECE", "#FAF9F5"],
  ["#2A1826", "#5A2440", "#C46686", "#EBCECE", "#FAF9F5"],
  ["#1B2314", "#2F3B22", "#788C5D", "#BCD1CA", "#FAF9F5"],
  ["#141413", "#123F42", "#2E9191", "#BCD1CA", "#FAF9F5"],
  ["#141413", "#30302E", "#C9A82D", "#E3DACC", "#FAF9F5"],
];
/** Clarté de 0 à 1 en un point, `x` et `y` de 0 à 1, `k` propre au nom. */
const MOTIFS: ((x: number, y: number, k: number) => number)[] = [
  (x, y) => (Math.hypot(x - 0.5, y - 0.5) < 0.36 ? 1 - Math.hypot(x - 0.6, y - 0.36) * 1.5 : 0.12 * y), // lune
  (x, y, k) => (Math.hypot(x - 0.5, y - 0.82) < 0.2 ? 1 : 0.4 + 0.3 * Math.sign(Math.sin(Math.atan2(y - 0.82, x - 0.5) * (16 + k * 8)))), // rayons
  (x, y, k) => 0.5 + 0.5 * Math.sin(Math.hypot(x, 1 - y) * (20 + k * 12)), // sillons
  (x, y, k) => 0.5 + 0.45 * Math.sin(y * 22 + Math.sin(x * 7 + k * 6) * 2), // vagues
  (x, y, k) => 0.95 - ((Math.max(Math.abs(x - 0.4 - k * 0.2), Math.abs(y - 0.45)) * 8) % 2) * 0.45, // couloir
  (x, y) => (Math.hypot(x - 0.5, y - 0.44) < 0.27 && y < 0.6 ? 1.1 - y * 0.7 : y > 0.6 ? 0.28 * (Math.floor(y * 18) % 2) : 0.55 - Math.abs(y - 0.6)), // soleil couchant
];
/** Trame de Bayer : deux couleurs mêlées en damier au lieu d'un dégradé. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const hash = (name: string) => [...name].reduce((sum, c) => (Math.imul(sum, 31) + c.codePointAt(0)!) >>> 0, 7);
export const paletteOf = (name: string) => PALETTES[hash(name) % PALETTES.length];

/** Une image de 32 × 32, agrandie sans lissage par la page : bien plus légère à afficher qu'un dessin vectoriel. */
function draw(name: string): string {
  const seed = hash(name);
  const palette = paletteOf(name);
  const motif = MOTIFS[Math.floor(seed / 7) % MOTIFS.length];
  const canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
  const pen = canvas.getContext("2d")!;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const light = Math.max(0, Math.min(0.999, motif((x + 0.5) / SIZE, (y + 0.5) / SIZE, (seed % 101) / 101))) * (palette.length - 1);
      pen.fillStyle = palette[Math.floor(light) + (light % 1 > (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16 ? 1 : 0)];
      pen.fillRect(x, y, 1, 1);
    }
  }
  return canvas.toDataURL();
}

const urls = new Map<string, string>();

/** Une image par nom, partagée par toutes les lignes qui la montrent. */
export function pixelCover(name: string): string {
  let url = urls.get(name);
  if (!url) {
    url = draw(name);
    urls.set(name, url);
  }
  return url;
}

/** L'image d'un titre, ou à défaut sa pochette en pixels. */
export const coverUrl = (src: string | null | undefined, name: string) => (src ? convertFileSrc(src) : pixelCover(name));
