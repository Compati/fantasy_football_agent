import { test } from "node:test";
import assert from "node:assert/strict";
import { kickedOffTeams, dropFrozen } from "../lib/ingest/freeze";

const now = Date.parse("2026-11-29T18:00:00Z");
const rows = [
  { team: "KC", commenceTime: new Date("2026-11-29T13:00:00Z") },
  { team: "DAL", commenceTime: new Date("2026-11-29T18:00:00Z") },
  { team: "SF", commenceTime: new Date("2026-11-29T21:25:00Z") },
];

test("kickedOffTeams includes games at or before now only", () => {
  assert.deepEqual([...kickedOffTeams(rows, now)].sort(), ["DAL", "KC"]);
});

test("dropFrozen removes rows for kicked-off teams", () => {
  const frozen = kickedOffTeams(rows, now);
  const out = dropFrozen([{ team: "KC" }, { team: "SF" }, { team: null }], (r) => r.team, frozen);
  assert.deepEqual(out.map((r) => r.team), ["SF", null]);
});
