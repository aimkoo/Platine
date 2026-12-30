import assert from "node:assert/strict";
import { test } from "node:test";
import { artistsOf, onePerArtist } from "./varied.ts";

const song = (title: string, channel: string | null = null) => ({ id: title, title, channel });

test("trouve l'artiste dans le titre et la chaîne", () => {
  assert.deepEqual(artistsOf(song("Daft Punk - One More Time", "DaftPunkVEVO")), ["daftpunk", "daft punk"]);
  assert.deepEqual(artistsOf(song("Metallica: Nothing Else Matters", "Metallica")), ["metallica"]);
  assert.deepEqual(artistsOf(song("JUL // LA FUSÉE // (JTPLS)", "Un fan")), ["un fan", "jul"]);
  assert.deepEqual(artistsOf(song("Alonzo, Jul - Normal")), ["alonzo"]);
  assert.deepEqual(artistsOf(song("Soolking ft. Gazo - Casanova")), ["soolking"]);
  assert.deepEqual(artistsOf(song("Édith Piaf – Milord", "Edith Piaf - Topic")), ["edith piaf"]);
  assert.deepEqual(artistsOf(song("Closer", "🎧")), []);
});

test("un titre par artiste, jamais celui de départ, même en invité", () => {
  const pick = onePerArtist(song("Ninho - Océan", "Ninho Officiel"), new Set(["Gazo - Rappel"]));
  const first = pick([
    song("Ninho - Océan", "Ninho Officiel"),
    song("NINHO - Autre titre", "Un fan"),
    song("SDM - Bantu ft. @Ninho", "SDM"),
    song("SDM - Cartier Santos", "SDM"),
    song("SDM - Bolide noir", "Un autre fan"),
    song("Gazo - Rappel", "Gazo"),
    song("Niska - Réseaux", "NiskaVEVO"),
    song("Closer"),
  ]);
  assert.deepEqual(first.map((s) => s.title), ["SDM - Cartier Santos", "Niska - Réseaux", "Closer"]);
  // La liste suivante se souvient de la première.
  assert.deepEqual(pick([song("Niska - Autre"), song("Closer"), song("Tiakola - Meuda")]).map((s) => s.title), ["Tiakola - Meuda"]);
});

test("un nom d'une lettre n'écarte que son propre artiste", () => {
  const pick = onePerArtist(song("-M- - Je dis aime", "M"), new Set());
  assert.deepEqual(pick([song("M - Machistador"), song("Coldplay - I'm yours")]).map((s) => s.title), ["Coldplay - I'm yours"]);
});
