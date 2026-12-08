import { test } from "node:test";
import assert from "node:assert/strict";
import { bracketStatus } from "../lib/features/playoffs";

// Shape of a real finished 6-team Sleeper bracket: the final carries p: 1.
const g = (m: number, r: number, t1: number, t2: number, w: number | null, p?: number) => ({
  m, r, t1, t2, w, l: w == null ? null : w === t1 ? t2 : t1, ...(p ? { p } : {}),
});
const done = [g(1, 1, 8, 7, 8), g(2, 1, 3, 9, 3), g(3, 2, 5, 8, 8), g(4, 2, 1, 3, 1),
  g(5, 2, 7, 9, 9, 5), g(6, 3, 8, 1, 8, 1), g(7, 3, 5, 3, 3, 3)];

test("only the winner of the p:1 final is champion", () => {
  assert.deepEqual(bracketStatus(done, "8"), { status: "champion", round: 3, rounds: 3, opponentRosterId: "1" });
  assert.deepEqual(bracketStatus(done, "1"), { status: "eliminated", round: 3, rounds: 3, opponentRosterId: "8" });
});

test("a team playing the unfinished final is alive with its opponent", () => {
  const live = [...done.slice(0, 5), g(6, 3, 8, 1, null, 1)];
  assert.deepEqual(bracketStatus(live, "1"), { status: "alive", round: 3, rounds: 3, opponentRosterId: "8" });
});

test("3rd and 5th place games don't revive an eliminated team", () => {
  assert.equal(bracketStatus(done, "3").status, "eliminated");
  assert.equal(bracketStatus(done, "3").round, 2);
  assert.equal(bracketStatus(done, "9").round, 1);
});
