import assert from "node:assert/strict";
import { test } from "node:test";
import { pickMix, weight } from "./mix.ts";
import { fadeCurve, levelOf } from "./sound.ts";

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.01, `${a} au lieu de ${b}`);

test("le volume visé est atteint sans saturer", () => {
  near(levelOf({ loudness: -8, peak: 1 }), 0.501); // trop fort : baissé de 6 dB
  near(levelOf({ loudness: -20, peak: 0.25 }), 1.995); // discret : monté de 6 dB
  near(levelOf({ loudness: -40, peak: 0.5 }), 2); // la crête limite la hausse
  near(levelOf({ loudness: -14, peak: 1.2 }), 1); // une crête hors limite ne baisse pas le titre
  assert.equal(levelOf({ loudness: null, peak: 0 }), 1);
});

test("le fondu garde une puissance constante", () => {
  const [up, down] = [fadeCurve(true), fadeCurve(false)];
  assert.deepEqual([up[0], down[64]], [0, 0]);
  up.forEach((u, i) => near(u ** 2 + down[i] ** 2, 1));
});

const NOW = 1_800_000_000;
const track = (id: number, more = {}) => ({ id, albumArtist: `a${id % 5}`, likedAt: null, playCount: 0, lastPlayedAt: null, ...more });

test("le mix préfère les favoris et laisse reposer ce qui vient de passer", () => {
  assert.ok(weight(track(1, { likedAt: 1 }), NOW) > weight(track(1), NOW));
  assert.ok(weight(track(1, { playCount: 9, lastPlayedAt: NOW - 60 }), NOW) < weight(track(1), NOW));
});

test("le mix ne répète pas et alterne les artistes", () => {
  const tracks = Array.from({ length: 40 }, (_, i) => track(i));
  const mix = pickMix(tracks, [], 200, NOW);
  assert.equal(mix.length, 200);
  mix.forEach((id, i) => assert.ok(!mix.slice(Math.max(0, i - 20), i).includes(id), `${id} revient trop tôt`));
  const same = mix.filter((id, i) => i && id % 5 === mix[i - 1] % 5).length;
  assert.ok(same < 20, `${same} fois le même artiste de suite`);
});

test("le mix tient avec une bibliothèque minuscule", () => {
  assert.deepEqual(pickMix([], [], 5, NOW), []);
  assert.deepEqual(pickMix([track(1)], [1], 3, NOW), [1, 1, 1]);
  const two = pickMix([track(1), track(2)], [1], 4, NOW);
  assert.deepEqual(two, [2, 1, 2, 1]);
});
