import { test } from "node:test";
import assert from "node:assert/strict";
import { benchEntries } from "../lib/agent/tools";

test("benchEntries ranks numeric values ascending, skips unknown, flags this week's bye", () => {
  const out = benchEntries(
    [
      { name: "A", marketValue: 300, byeWeek: 14 },
      { name: "B", marketValue: 90, byeWeek: 13 },
      { name: "C", marketValue: "unknown" },
      { name: "D", marketValue: 150 },
    ],
    13,
  );
  const by = Object.fromEntries(out.map((e) => [e.name, e]));
  assert.equal(by.B.dropOrder, 1);
  assert.equal(by.D.dropOrder, 2);
  assert.equal(by.A.dropOrder, 3);
  assert.equal("dropOrder" in by.C, false);
  assert.equal(by.B.byeThisWeek, true);
  assert.equal(by.A.byeThisWeek, false);
  assert.equal(by.C.byeThisWeek, false);
});

test("benchEntries ranks playoff points, 1 = most, only for numeric values", () => {
  const out = benchEntries(
    [
      { name: "A", marketValue: 92, playoffPtsPerWeek: 7.9 },
      { name: "B", marketValue: 142, playoffPtsPerWeek: 5.6 },
      { name: "C", marketValue: 250, playoffPtsPerWeek: 9.1 },
      { name: "D", marketValue: 300, playoffPtsPerWeek: "unknown" },
    ],
    13,
  );
  const by = Object.fromEntries(out.map((e) => [e.name, e as Record<string, unknown>]));
  assert.equal(by.C.playoffRankOnBench, "1 of 3 (1 = most playoff points)");
  assert.equal(by.A.playoffRankOnBench, "2 of 3 (1 = most playoff points)");
  assert.equal(by.B.playoffRankOnBench, "3 of 3 (1 = most playoff points)");
  assert.equal("playoffRankOnBench" in by.D, false);
});

import { depthByPosition } from "../lib/agent/tools";
test("depthByPosition counts rostered and benched players per position", () => {
  const all = [{ position: "WR" }, { position: "WR" }, { position: "WR" }, { position: "RB" }];
  const bench = [{ position: "WR" }, { position: "RB" }];
  assert.deepEqual(depthByPosition(all, bench), { WR: { rostered: 3, onBench: 1 }, RB: { rostered: 1, onBench: 1 } });
});
