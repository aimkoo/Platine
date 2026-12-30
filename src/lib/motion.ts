/** Trajectoires des effets. Fonctions pures : temps en secondes, positions relatives au centre. */

export const clamp = (p: number) => Math.max(0, Math.min(1, p));
export const slowIn = (p: number) => p ** 3;
export const slowOut = (p: number) => 1 - (1 - p) ** 3;
/** Dépasse un peu la cible puis revient, comme un ressort. */
export const spring = (p: number) => 1 + 2.4 * (p - 1) ** 3 + 1.4 * (p - 1) ** 2;

export interface Cell {
  /** Colonne et ligne. */
  column: number;
  row: number;
  radius: number;
  angle: number;
  /** De 0 au centre à 1 dans les coins. */
  distance: number;
  /** Au hasard de 0 à 1 : deux morceaux voisins ne bougent jamais pareil. */
  chance: number;
}

/** Découpe un rectangle en `count` morceaux environ, presque carrés. */
export function slice(width: number, height: number, count: number) {
  const columns = Math.max(1, Math.round(Math.sqrt((count * width) / height)));
  const rows = Math.max(1, Math.round(count / columns));
  const [w, h] = [width / columns, height / rows];
  const cells: Cell[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const [x, y] = [(column + 0.5) * w - width / 2, (row + 0.5) * h - height / 2];
      const radius = Math.hypot(x, y);
      cells.push({ column, row, radius, angle: Math.atan2(y, x), distance: (radius * 2) / Math.hypot(width, height), chance: Math.random() });
    }
  }
  return { w, h, cells };
}

const at = (radius: number, angle: number, size: number) => ({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, size });

/** Tous les morceaux sont au centre. */
export const GATHERED = 0.66;
/** Le départ gagne du centre vers les bords, puis tout est aspiré en spirale. */
export function leave({ radius, angle, distance, chance }: Cell, t: number) {
  const p = clamp((t - 0.24 * distance - 0.08 * chance) / 0.34);
  return at(radius * (1 - slowIn(p)), angle + 2.4 * p * p, 1 - 0.7 * p);
}

/** Tous les morceaux sont en place. */
export const LANDED = 0.66;
/** Explosion depuis le centre : chacun dépasse sa place, puis s'y pose. */
export function land({ radius, angle, chance }: Cell, t: number) {
  const p = clamp((t - 0.06 * chance) / (0.45 + 0.15 * chance));
  return at(radius * spring(p), angle - 1.1 * (1 - p) ** 2, 0.3 + 0.7 * p);
}
