import { test } from "node:test";
import assert from "node:assert/strict";
import { findHandcuffs, type DepthRb } from "../lib/features/handcuff";

const rb = (sleeperId: string, nflTeam: string, depthOrder: number | null, injuryStatus: string | null = null): DepthRb => ({
  sleeperId, name: sleeperId, nflTeam, depthOrder, injuryStatus,
});

test("picks the next healthy back behind a lead back", () => {
  const lead = rb("lead", "SF", 1);
  const all = [lead, rb("hurt", "SF", 2, "IR"), rb("next", "SF", 3, "Questionable"), rb("deep", "SF", 4), rb("other", "KC", 2)];
  assert.equal(findHandcuffs([lead], all)[0].backup?.sleeperId, "next");
});

test("no handcuff entry for a back who isn't first on the chart", () => {
  assert.deepEqual(findHandcuffs([rb("b", "SF", 2), rb("ir", "MIA", 5, "IR"), rb("n", "KC", null)], []), []);
});

test("backup is null when nobody healthy is listed behind", () => {
  const lead = rb("lead", "SF", 1);
  assert.equal(findHandcuffs([lead], [lead, rb("x", "SF", null), rb("y", "SF", 2, "Out")])[0].backup, null);
});
