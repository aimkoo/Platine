import assert from "node:assert/strict";
import { test } from "node:test";
import { add, EMPTY, remove, setShuffle, start, step, type Queue } from "./queue.ts";

const ids = (queue: Queue) => queue.entries.map((entry) => entry.id);
const current = (queue: Queue) => queue.entries[queue.index]?.id;

test("avance, recule et boucle", () => {
  const queue = start([1, 2, 3], 2, false);
  assert.equal(step(queue, 1, "off"), null);
  assert.equal(step(queue, 1, "all"), 0);
  assert.equal(step(queue, -1, "off"), 1);
  assert.equal(step(start([1, 2, 3], 0, false), -1, "all"), 2);
  assert.equal(step(EMPTY, 1, "all"), null);
});

test("l'aléatoire garde le titre en cours et se défait", () => {
  const all = Array.from({ length: 50 }, (_, i) => i);
  const shuffled = start(all, 20, true);
  assert.equal(shuffled.index, 0);
  assert.equal(current(shuffled), 20);
  assert.notDeepEqual(ids(shuffled), all);
  assert.deepEqual(ids(shuffled).toSorted((a, b) => a - b), all);
  const later = setShuffle({ ...shuffled, index: 7 }, false);
  assert.deepEqual(ids(later), all);
  assert.equal(current(later), shuffled.entries[7].id);
});

test("ajoute après le titre en cours ou à la fin", () => {
  const queue = start([1, 2, 3], 0, false);
  assert.deepEqual(ids(add(queue, 9, "next")), [1, 9, 2, 3]);
  assert.deepEqual(ids(add(queue, 9, "end")), [1, 2, 3, 9]);
  assert.equal(current(add(EMPTY, 9, "next")), 9);
});

test("un doublon ne perturbe ni l'aléatoire ni le retrait", () => {
  const queue = add(start([1, 2], 0, false), 1, "end");
  const back = setShuffle(setShuffle({ ...queue, index: 2 }, true), false);
  assert.equal(back.index, 2);
  const second = queue.entries[2];
  assert.deepEqual(ids(remove(queue, (entry) => entry === second)), [1, 2]);
});

test("le retrait garde la bonne position", () => {
  const queue = start([1, 2, 3], 1, false);
  assert.equal(current(remove(queue, (entry) => entry.id === 1)), 2);
  assert.equal(current(remove(queue, (entry) => entry.id === 2)), 3);
  assert.equal(current(remove(start([1, 2], 1, false), (entry) => entry.id === 2)), 1);
  assert.equal(remove(start([1], 0, false), () => true), EMPTY);
});
