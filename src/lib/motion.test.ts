import assert from "node:assert/strict";
import { test } from "node:test";
import { GATHERED, land, LANDED, leave, slice } from "./motion.ts";

test("une pochette se défait jusqu'au centre et se repose exactement", () => {
  const { w, h, cells } = slice(320, 180, 900);
  assert.ok(Math.abs(cells.length - 900) < 60 && Math.abs(w / h - 1) < 0.1);
  for (const cell of cells) {
    const home = [(cell.column + 0.5) * w - 160, (cell.row + 0.5) * h - 90];
    for (const place of [leave(cell, 0), land(cell, LANDED)]) {
      assert.ok(Math.abs(place.x - home[0]) < 1e-6 && Math.abs(place.y - home[1]) < 1e-6 && place.size === 1);
    }
    for (const place of [leave(cell, GATHERED), land(cell, 0)]) assert.ok(Math.hypot(place.x, place.y) < 1e-6);
  }
});
