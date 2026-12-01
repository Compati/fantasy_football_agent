import { test } from "node:test";
import assert from "node:assert/strict";
import { mae, pairwiseAccuracy, wouldWin, slopeThroughOrigin } from "@/lib/backtest";

test("mae averages absolute errors", () => {
  assert.equal(mae([{ proj: 10, actual: 14 }, { proj: 10, actual: 8 }]), 3);
  assert.ok(Number.isNaN(mae([])));
});

test("pairwiseAccuracy counts correctly-ordered same-position pairs", () => {
  const r = pairwiseAccuracy([
    { position: "WR", proj: 15, actual: 20 },
    { position: "WR", proj: 12, actual: 10 }, // vs first: correct
    { position: "WR", proj: 11, actual: 25 }, // vs first: wrong; vs second: wrong
    { position: "RB", proj: 30, actual: 0 }, // different position: ignored
  ]);
  assert.deepEqual([r.correct, r.total], [1, 3]);
});

test("pairwiseAccuracy maxGap keeps only close calls", () => {
  const r = pairwiseAccuracy(
    [
      { position: "WR", proj: 15, actual: 20 },
      { position: "WR", proj: 14, actual: 10 },
      { position: "WR", proj: 5, actual: 1 },
    ],
    1.5,
  );
  assert.equal(r.total, 1);
});

test("wouldWin needs to beat every bid; ties lose", () => {
  assert.equal(wouldWin(14, [13, 13, 1]), true);
  assert.equal(wouldWin(13, [13, 1]), false);
  assert.equal(wouldWin(0, []), true);
});


test("slopeThroughOrigin recovers an exact slope and reports a tiny SE", () => {
  const xs = [1, 2, 3, 4, 5];
  const r = slopeThroughOrigin(xs, xs.map((x) => 0.5 * x));
  assert.ok(Math.abs(r.beta - 0.5) < 1e-12);
  assert.ok(r.se < 1e-9);
});

test("slopeThroughOrigin: pure noise gives a slope within ~2 SE of zero", () => {
  const xs = Array.from({ length: 200 }, (_, i) => (i % 10) - 4.5);
  const ys = Array.from({ length: 200 }, (_, i) => (((i * 7919) % 13) - 6) / 3); // fixed pseudo-noise
  const r = slopeThroughOrigin(xs, ys);
  assert.ok(Math.abs(r.beta) < 2 * r.se, `beta ${r.beta} se ${r.se}`);
});

test("slopeThroughOrigin: too few points -> NaN", () => {
  assert.ok(Number.isNaN(slopeThroughOrigin([1], [1]).beta));
});
