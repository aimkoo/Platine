export type Repeat = "off" | "all" | "one";

/** Un objet par place dans la file : le même titre peut y figurer plusieurs fois. */
export interface Entry {
  readonly id: number;
}

/** Valeur immuable. `original` garde l'ordre d'avant le mode aléatoire. */
export interface Queue {
  readonly entries: readonly Entry[];
  readonly original: readonly Entry[];
  readonly index: number;
}

export const EMPTY: Queue = { entries: [], original: [], index: -1 };

export function start(ids: number[], at: number, shuffle: boolean): Queue {
  const entries = ids.map((id) => ({ id }));
  const queue = { entries, original: entries, index: at };
  return shuffle ? setShuffle(queue, true) : queue;
}

/** Le titre en cours ne change pas : il passe en tête, ou retrouve sa place d'origine. */
export function setShuffle(queue: Queue, on: boolean): Queue {
  const current = queue.entries[queue.index];
  if (!current) return queue;
  if (!on) return { ...queue, entries: queue.original, index: queue.original.indexOf(current) };
  const rest = queue.entries.filter((entry) => entry !== current);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return { ...queue, entries: [current, ...rest], index: 0 };
}

/** Position suivante (`1`) ou précédente (`-1`), ou `null` au bout de la file. */
export function step(queue: Queue, delta: 1 | -1, repeat: Repeat): number | null {
  const { length } = queue.entries;
  if (length === 0) return null;
  const next = queue.index + delta;
  if (next >= 0 && next < length) return next;
  return repeat === "off" ? null : (next + length) % length;
}

export function add(queue: Queue, id: number, where: "next" | "end"): Queue {
  const entry = { id };
  const insert = (list: readonly Entry[]) => {
    const current = queue.entries[queue.index];
    const at = where === "end" || !current ? list.length : list.indexOf(current) + 1;
    return list.toSpliced(at, 0, entry);
  };
  return { entries: insert(queue.entries), original: insert(queue.original), index: Math.max(queue.index, 0) };
}

/** Retire des places. Si le titre en cours part, l'index désigne celui qui le suivait. */
export function remove(queue: Queue, gone: (entry: Entry) => boolean): Queue {
  const entries = queue.entries.filter((entry) => !gone(entry));
  if (entries.length === 0) return EMPTY;
  const before = queue.entries.slice(0, queue.index).filter((entry) => !gone(entry)).length;
  return {
    entries,
    original: queue.original.filter((entry) => !gone(entry)),
    index: Math.min(before, entries.length - 1),
  };
}
