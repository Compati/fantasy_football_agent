import { test } from "node:test";
import assert from "node:assert/strict";
import { playoffWindow, summarizeOutlook } from "@/lib/features/playoff-window";

const settings = { playoff_week_start: 15, playoff_teams: 6 };

test("playoffWindow: 6 teams from week 15 -> weeks 15-17, 5 regular-season weeks left at week 10", () => {
  const w = playoffWindow(settings, 10);
  assert.equal(w.playoffStart, 15);
  assert.deepEqual(w.playoffWeeks, [15, 16, 17]); // 6 teams = 3 rounds
  assert.equal(w.regularSeasonWeeksLeft, 5);
});

test("playoffWindow: during the playoffs only the remaining weeks are left", () => {
  const w = playoffWindow(settings, 16);
  assert.deepEqual(w.playoffWeeks, [16, 17]);
  assert.equal(w.regularSeasonWeeksLeft, 0);
});

test("playoffWindow: no playoff settings (Guillotine) -> no window", () => {
  const w = playoffWindow({ playoff_week_start: 0 }, 10);
  assert.equal(w.playoffStart, null);
  assert.deepEqual(w.playoffWeeks, []);
  assert.equal(playoffWindow(undefined, 10).playoffStart, null);
});

test("summarizeOutlook: averages only the published weeks (missing = unknown, not 0)", () => {
  const w = playoffWindow(settings, 10);
  const proj: Record<number, number> = { 15: 12, 16: 9 }; // week 17 unpublished
  const o = summarizeOutlook((wk) => proj[wk] ?? null, 7, w);
  assert.equal(o.playoff!.total, 21);
  assert.equal(o.playoff!.perWeek, 10.5);
  assert.equal(o.playoff!.projectedWeeks, 2);
  assert.deepEqual(o.bye, { week: 7, upcoming: false }); // already past at week 10
});

test("summarizeOutlook: a bye still ahead is flagged; no bye -> null", () => {
  const w = playoffWindow(settings, 10);
  assert.deepEqual(summarizeOutlook(() => 5, 11, w).bye, { week: 11, upcoming: true });
  assert.deepEqual(summarizeOutlook(() => 5, 10, w).bye, { week: 10, upcoming: true }); // this week
  assert.equal(summarizeOutlook(() => 5, null, w).bye, null);
});

test("summarizeOutlook: no playoff window -> playoff is null but the bye still reports", () => {
  const w = playoffWindow(undefined, 10);
  const o = summarizeOutlook(() => 5, 12, w);
  assert.equal(o.playoff, null);
  assert.equal(o.bye?.week, 12);
});

test("summarizeOutlook: no published future projection -> perWeek null, never 0", () => {
  const w = playoffWindow(settings, 10);
  const o = summarizeOutlook(() => null, 6, w);
  assert.equal(o.playoff!.perWeek, null);
  assert.equal(o.playoff!.projectedWeeks, 0);
});
