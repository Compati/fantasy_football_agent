# Dev log


## RESUME HERE (2026-12-07, end of day)

State: all committed and pushed. 128 tests, tsc + lint clean. The latest agent change (playoff `percents`) and the
new `handcuff` eval case are **not verified against the model**: Anthropic credit ran out. "Ask the agent" and
evals will not work until credit is added. Untracked on purpose: docs/demo-backup.txt, docs/talking-points.md.

Next steps, in order:
1. Add API credit, then run (PLAN_WEEK = next week if Mon/Tue), all cases but guillotine-survival (Alex is out):
   `PLAN_WEEK=14 npx tsx scripts/agent-eval.ts cross-league partial-league-name bad-league faab-bid drop-candidate handcuff trade-eval unknown-player advise-only playoff-odds --runs 5`
   Last full set (12-01): 36/45. advise-only was 4/5 then.
2. Wk15: check `get_playoff_picture` live in the bracket (Alex was seed 8 of 6 spots in both H2H leagues; may be out).
3. Vegas backtest once there are more frozen snapshots (wk13, wk14 captured; keep capturing weekly before Thursday).

Possible improvements:
- Deploy to Vercel + Neon (phone access; needs account setup by Alex).
- ntfy injury alerts (easier after deploy); scheduled mode; recommendation scoring.
- Show handcuffs on the league page / advisor (agent-only today).

Gotchas: line endings are mixed per file. No Python.

## 2026-12-07 (later) — refresh loop fix, eval follow-up

- `ensureProjectionsFresh` no longer re-scrapes a week whose games have all kicked off (f2649bb).
- Eval x5 on wk14: partial-league-name 5/5, faab-bid 5/5, cross-league 4/5. The failure misquoted a playoff %
  (said 1.9%, tool had 0.196), so get_playoff_picture now returns ready-made `percents` strings and the prompt
  says to copy them. Tool output checked directly; agent behavior not re-tested.
- Added `handcuff` eval case. Fixed the eval runner silently dropping the first case id when --model was absent.
- The full run after these changes was 0/50 only because of "credit balance too low" - ignore it.

## 2026-12-07 — bracket bug, handcuffs, wk14 snapshot

- **Bug found on real 2025 brackets:** Sleeper tags the championship game `p: 1`; we dropped every `p` game as placement, so both finalists read "champion" and a team in the final had no opponent. Fixed + tests (tests/bracket-real.test.ts).
- **Handcuffs:** `Player.depthOrder` (Sleeper `depth_chart_order`, migration player_depth_order), `lib/features/handcuff.ts`, agent tool `get_handcuffs`. Only backs listed 1st get one; backup = next healthy. Depth order is not workload.
- Wk14 snapshot taken Mon 12-07 (15 games, 14 with lines; FFToday not published yet).

## 2026-11-30/12-01 — eval baseline + drop-candidate fix

Baseline (`PLAN_WEEK=13 agent-eval.ts --runs 5`, 9 cases, guillotine-survival skipped - Alex is out of that league): **35/45 (78%)**. Per case: partial-league-name 5, bad-league 5, trade-eval 5, unknown-player 5, playoff-odds 5, advise-only 4, cross-league 3, faab-bid 3, **drop-candidate 0**. (An earlier run hit 'credit balance too low' mid-way - ignore it.)
drop-candidate cause: the 11-16 prompt rule "drop needs low value AND low playoffPtsPerWeek" made the model reconcile conflicting numbers by misquoting them (claimed 7.9 was lowest vs 5.6/5.9/6.5), plus a bye inferred from a 0 projection and miscounted position depth. Fix: tool computes what the model got wrong - bench entries get `dropOrder`, `playoffRankOnBench`, `byeThisWeek`; `depthByPosition` counts; prompt now says a drop is a SUGGESTION (default dropOrder 1; a specific need like an RB handcuff or an upside pickup can change it), quote ranks instead of comparing, no comparative words about other players. Result: drop-candidate 0/5 -> 4/5, full set **36/45 (80%)**. Not done: no handcuff detection in the data - "handcuff" is prompt framing only. partial-league-name fell 5->3 (judge grounded x2) - possibly noise, recheck. cross-league 3/5 and faab-bid 2-3/5 still open.
Gotcha: kicked-off weeks are frozen (see 11-30 freeze entry) so on a Monday run evals with PLAN_WEEK=<next week>.

## 2026-11-30 — pre-game snapshots are frozen at kickoff

`lib/ingest/freeze.ts`: once a team's game has kicked off (GameLine.commenceTime <= now), its stored
GameLine and Projection rows are neither overwritten nor added to. `refreshGameLines` keeps kicked-off
teams' rows; `refreshProjections` skips those players (DEF ids = team abbrevs). Verified live on wk10
(`scripts/freeze-check.ts`, PLAN_WEEK=10): 1,936 frozen projection rows + 28 lines identical (values and
updatedAt) after a full refresh. Side effects to remember: a week first loaded AFTER its games started
stays empty/partial (intended - post-kickoff numbers are contaminated), and once every game of a week has
kicked off the newest updatedAt stops advancing, so `ensureProjectionsFresh` sees the week as stale and
re-scrapes on each call until Sleeper advances the week. Weeks before wk3 (and 7-9, 11) have no snapshots.


## 2026-11-16 — backtest re-run (no reweighting), Vegas test inconclusive, playoff-week waivers/drops

**Projections backtest, wk 1-9 (2026).** Blend MAE 5.08 vs best single source CBS 5.14 — the earlier
"CBS alone 4.58" was NOT real. Only weeks 3-5 have stored pre-game snapshots; restricting to those
(`backtest.ts projections --stored-only`, n=680): blend 5.33, CBS 5.46, FFToday 5.48, Sleeper 5.32,
and the paired test says the blend beats CBS by 0.12 ± 0.05 and FFToday by 0.15 ± 0.05; vs
Sleeper/ESPN/old 2-source it is within noise. **Decision: no reweighting.** The old CBS edge came
from re-fetched past-week pages that may include post-kickoff updates. Backtest now prints a paired
"blend vs each method" noise check.

**Vegas (`backtest.ts vegas`) — INCONCLUSIVE.** Slope of (actual − proj) on proj × (implied/mean − 1):
+0.42 ± 0.16 overall (RB +0.88 ± 0.26, others within noise), leave-one-week-out MAE 5.368 → 5.307,
but n=252 and effectively ONE clean week: GameLine rows for wk 4/5 were refreshed after kickoff
(2/32 and 10/30 still have a total — books drop finished games), and wk 6+ has no complete stored
projection snapshot. Don't act on it. **Blocker for both backtests = pre-game snapshots get
overwritten.** Fix idea (not built): never overwrite a game's line once it has kicked off, and keep
an append-only projection snapshot per week (or run the refresh before Thursday's kickoff weekly).

**Playoff-week awareness** (`lib/features/playoff-window.ts`). Premise check: all NFL byes fall in
weeks 5-14 and both H2H leagues start playoffs in wk 15 (6 teams → weeks 15-17), so NO player has a
bye inside the playoff window; byes only matter for the stretch run. So waiver targets and
get_lineup_advice (starters + bench) now carry `playoffPtsPerWeek` (Sleeper's future-week
projection averaged over the weeks that have one; missing = "unknown", never 0) and `byeWeek` /
`byeStillAhead`. `get_waiver_targets` has `focus: "playoffs"` to rank by it; league page waiver table
has a Playoffs column. Prompt rule: a drop needs BOTH low market value AND low playoff pts/week;
mention a bye only for pre-playoff weeks; future-week numbers are single-source. Live check wk 10:
Watson 15.3/wk, Cam Ward 15.2, Hampton (bench) 8.2. Found+fixed: QB2s with no future projection
were showing 0. 114 tests. Not covered by an agent eval case (needs the API key).

## 2026-11-13 — playoff-aware advice; eval `--runs N`

**Playoff picture** (`lib/features/playoffs.ts`, agent tool `get_playoff_picture`). For H2H leagues:
current seed vs the cut line and the chance of making the playoffs, from a seeded Monte Carlo of the
remaining schedule (Sleeper publishes future pairings; weekly score ~ Normal(strength, 27), strength =
points per game shrunk toward the league mean; seeding = wins then points-for). It also reruns the
sim with this week's game forced to a win and to a loss, so the agent can say how much the game
matters. Once the playoffs start it reads Sleeper's `winners_bracket` (alive / eliminated / opponent).
Guillotine leagues return "not applicable". System prompt got a Playoffs rule (favor ceiling on
must-win close calls; quote the tool's numbers). Live (wk 10): Panini seed 8 → 23.8% (win 35.7% /
lose 12.2%); Escalated seed 11 → 23.3%. 96 tests. **Bracket path is unit-tested on fixtures only; check
it against real data when playoffs start (wk 15).** Not modeled: first-round byes, league-specific
tiebreakers other than points-for.

**Projections guard** (`ensureProjectionsFresh` in `lib/ingest/projections.ts`). Readers used to take
whatever was in the table, so an empty week became zeros. Now start/sit, waivers, matchup, survival,
trade finder and `lookup_player` call it first: refresh when the week has <50 rows or the newest is
>12h old (single-flight, 10-min retry cooldown after a failure); a failed refresh is tolerated if old
rows exist; if the week is still empty it throws `ProjectionsUnavailableError` ("Week N projections
are not loaded…"). The agent gets that text as a tool error to relay; the league page shows it as a
notice instead of crashing. 8 tests (fake store, no network). Cost: the first tool call after 12h
can take a while (4-source scrape).

**League page:** new `PlayoffPanel` (seed, odds, win/lose odds, standings around the cut line,
bracket status). Odds >99.5% show ">99%" so a sim never reads as certain.

**Eval `--runs N`.** `scripts/agent-eval.ts --runs 5` runs every case N times and prints a per-case
pass rate plus the checks that fail most. New case `playoff-odds`. **Baseline NOT recorded:** the
`ANTHROPIC_API_KEY` in `.env` returned 401 invalid x-api-key, so all 45 runs crashed.

## 2026-10-12 — plan next week (`PLAN_WEEK`); cancelled-game fix; eval variance

**Problem.** The presentation is during Monday Night Football. Sleeper's `/state/nfl` still says
Week 5 until Tuesday, so the agent was advising on a week that is already decided.

**`PLAN_WEEK`.** Every feature and ingest gets the week from `getNflState()` (`lib/sleeper.ts`), so
the override lives there: `PLAN_WEEK=6` replaces the live week; unset = unchanged behavior. Set per
terminal (`$env:PLAN_WEEK = "6"`), then run the refresh so Week 6 projections exist (Sleeper, ESPN
and CBS had them on Monday; FFToday had none yet, so consensus is 3 sources).

**Bug found doing this.** Loading Week 6 game lines failed on a unique constraint: Sleeper's schedule
keeps a cancelled game (DAL–SEA) next to the rescheduled ones, so two teams appeared twice in the
week. `refreshGameLines` now skips `status === "canceled"`. Week 5 never hit it.

**Verified with PLAN_WEEK=6.** Tool smoke test clean. Next-week demo question: 6 turns, 7 calls, 25s;
picked Escalated Calls (51%), +6.5 lineup swap, noticed the starting DEF on bye and bid on a
replacement. 90 tests.

**Eval variance.** Two Sonnet 5 eval runs on Week 6 scored 6/9 and 7/9 (below the 80% threshold),
after 9/9 on Oct 1 and Oct 11. Failing cases differ between runs; each is one ungrounded or
misquoted phrase caught by the judge. `trade-eval` failed both Week 6 runs for not passing on the
tool's "estimated value" warning. So a single eval run is not a stable score: after the presentation,
run each case several times and report a pass rate, and tighten the prompt on relaying tool warnings.

## 2026-10-11 — Haiku vs Sonnet for the agent; slide deck

No code change. Tried Haiku 4.5 as the agent's default (the course guide says to use the cheapest
model that can do the task), measured it, and went back to Sonnet 5.

| Agent model | Eval set (Opus 5 judge) | Demo question |
|---|---|---|
| Haiku 4.5 | 4/9 | 5 turns, 11 calls, 13s, 25k in |
| Sonnet 5 | 9/9 | 7 turns, 10 calls, 34s, 43k in |

Haiku chose sensible tools and looped normally. All five failures were in the answer: a $15 bid no tool
returned, "9 to 11 scoring weeks remaining" (no tool returns league length), "injury concerns" for
Ekeler (no injury data was fetched), the Guillotine rank read backwards plus an invented standing, and
no statement that it can't place a waiver claim. Sonnet's 9/9 is its second clean run (first was
2026-10-01), and the first since the stale-roster fix.

**Stale projections.** The first Haiku demo run was before this week's refresh: every tool returned
zeros and "no waiver targets". The agent declined to recommend moves, but guessed the cause ("data is
between updates, try again in 10–15 minutes"). Decided not to touch code before the presentation.
After Oct 12: have the tools say "week N projections not loaded, run the refresh" instead of returning
zeros, and refresh automatically in code (same pattern as `ensureRostersFresh`), not as an agent tool:
whether data is stale has one right answer. A refresh takes 1–2 minutes, so it also can't fire
mid-demo. The first `list_my_leagues` of the day took 50s for the roster re-sync.

**Deck.** `docs/Fantasy-Agent-Presentation.pptx`, 6 slides with timed speaker notes (4:30 total):
title, problem, the loop + fetch/compute/decide layers, what the agent decides, live demo, what
testing caught + limits + next.

**Likely Q&A soft spot.** The course guide says tools should return facts and the model should make
the call. `get_lineup_advice` (swaps), `suggestedBid` and `evaluate_trade`'s verdict lean toward
returning decisions. Each is arithmetic with one right answer; the model's judgment is across tools
(which league, is a pickup a real upgrade, who to drop, what to check next). Single-tool questions are
close to a script; the demo question is not.

**Next:** timed rehearsal; screenshots + text backup with `DEMO_ANON=1`; refresh data Monday morning;
upload the repo to Canvas.

## 2026-10-09 — repo tidy + README pass for the presentation

No behavior change; docs, one test rename and a comment. Went through every file in the repo to check
the layout before presenting (part of the grade is an organized repo and knowing what each file does).
The layout held up; the README was the stale part.

**README.**
- Intro now says Sleeper only (it claimed Sleeper and Yahoo). New "Other platforms" note: Yahoo is
  built (`lib/yahoo/`) but blocked by Yahoo's approval program; ESPN leagues are the more realistic
  next platform (not built; projections from ESPN are already used, league access is separate work).
- New "From pipeline to agent" subsection in the agent section: the first AI version was a data
  pipeline with an LLM summarizing at the end (`context.ts` + `advisor.ts`); the agent reverses who
  chooses the steps; both remain. Long version is still `docs/agent.md`.
- New "The app around the agent" bridge: everything below it is what was built first and what the
  agent runs on, the start of a larger app.
- "How it fits together" rewritten. The old diagram named `yahoo.ts` and `reddit.ts` (neither exists)
  and showed one projection source. Now a one-line flow plus a table of the six sources and clients.
- New "Repo map" section (folder tree, one line per folder). Was only in the cheat sheet.
- "18 unit tests" → 90.

**Small cleanups.** `tests/features.test.ts` → `tests/trade.test.ts` (it only tests `trade.ts`; every
other test is named after its module). `lib/agent/trace.ts` header now says it prints both the advisor
and the agent loop. Deleted two empty untracked folders (`certificates/`, `types/`). 90 tests pass.

**Looked at and left alone until after Oct 12:** `lib/agent/` holds both the agent and the older
pipeline; `scripts/phase2-check.ts` is an opaque name for the data-refresh command (renaming touches
the README, cheat sheet and agent.md); API clients sit loose in `lib/` while Yahoo has a folder.

**Next:** test runs of the agent (smoke test, demo question a few times, eval set, which has still not
been re-run since the stale-roster fix); slide deck + timed rehearsal; backup demo run; course repo.

## 2026-10-05 — demo anonymize flag; harder demo question

**Demo question.** The old one ("Which of my leagues needs the most attention?") finished in 3 turns,
too short to show the loop. Tried three harder ones live (one run each, `DEMO_ANON=1`, Sonnet 5):

| Question | Turns | Calls | Time |
|---|---|---|---|
| Find the trouble league, then fix it (lineup, waiver + bid + drop, news) | 7 | 10 | 44s |
| Game plan for the riskiest league (lineup, waiver, trade, news) | 5 | 9 | 49s |
| "McConkey is hurt, what do I do across my leagues" | 4 | 10 | 35s |

Picked the first: every step depends on the previous result, and in turn 5 it checked WR waivers on its
own after RB/TE came back as non-upgrades. Now the default of `scripts/agent-check.ts` (no argument)
and first example on the `/agent` page. The eval set's `cross-league` case keeps the old question.
Costs ~46k input tokens per run and ~45 s of the 2:00 demo slot, so no follow-up question.

**Anonymize flag.**

`DEMO_ANON=1` hides other managers' team names for the presentation. `lib/agent/anonymize.ts` (pure,
unit-tested): other teams become "Team 1…N" per league in roster-id order; `runTool` rewrites each
tool result before the model sees it, so the names never reach the model, the printout or the answer.
Whole string values only (a substring replace could mangle player names). My own team name and league
names stay. Verified live: tool smoke test and the demo question both show "vs Team 10" / "vs Team 4";
that run was also the first full demo question since the stale-roster fix (3 turns, 7 calls, 11.6s).
The eval set has not been re-run since that fix. 90 tests.

**Next:** slide deck + timed rehearsal (rehearse the new question a few times); backup demo run; course repo; then autonomous scheduled mode,
deploy.

## 2026-10-01 — agent eval set + LLM judge; stale-roster fix; presentation cheat sheet

**Evals.** `scripts/agent-eval.ts` runs 9 fixed questions through `runAgent` and scores each with code
checks (`lib/agent/eval-checks.ts`, pure + unit-tested) and an LLM judge (`lib/agent/judge.ts`, Opus 5
grading the Sonnet 5 agent on grounded / followsRules / answersQuestion / meetsExpectation, with quoted
evidence). A case passes only if everything passes; run passes at 80%, exit 1 below. Flags: case ids,
`--model`, `--no-judge`, `--trace`. Transcripts → `evals/results/` (gitignored, real league data).
`runAgent` gained an optional `onToolOutput` hook so evals see full tool outputs (events carry only the
summary). First run 7/9: (1) asked to "put in a waiver claim", the agent never said it can't → prompt
rule added; (2) judge failed "high end wins ~80%" as invented because it couldn't see tool descriptions
→ judge now gets them; (3) $-grounding check missed "20 FAAB" phrasing → matches both. Re-run 9/9 (one
run per case: a regression net, not a reliability number).

**Stale rosters.** Alex's demo run advised on old rosters (Achane, already dropped, still "on the
team"; claimed players still "available"). Cause: only the web pages + daily cron synced rosters;
`phase2-check.ts` refreshes projections/values only. Fix: `ensureRostersFresh` in `tools.ts`: every
tool call re-syncs leagues older than 5 min via `refreshSleeperLeagueIfStale`, one sync at a time per
user (parallel tool calls share the in-flight promise), falls back to the stored copy if Sleeper is
down. Verified on the tools directly (Achane now a free agent; swaps + waiver lists changed). Not yet
re-verified: full demo question and eval set after this change.

**Docs.** `docs/agent.md` Stage 9 + requirements table; new `docs/presentation-cheatsheet.md` (folder
layout, "how was it built / what tools" answers, terminal prep steps). 88 tests.

**Next:** slide deck + timed rehearsal; anonymize flag; backup demo run; course repo; then autonomous
scheduled mode, deploy.

## 2026-09-29 — "Ask the agent": a real tool-use agent loop (class mini-project)

Until now the "agent" was a fixed pipeline (build all context → one `messages.parse`). Added a
hand-rolled agent loop where Claude picks tools itself: `lib/agent/tools.ts` (9 read-only tools
wrapping existing features), `lib/agent/loop.ts` (`messages.create` + tools, ≤10 turns, parallel tool
execution, tool errors returned as `is_error`), `app/api/agent/route.ts` (NDJSON stream of tool calls +
answer), `/agent` chat page (live tool-call list, follow-ups, model picker) linked from the dashboard,
terminal trace (`traceAgent*`), `scripts/agent-check.ts` (`--tools` smoke test). Live-tested on wk 4:
cross-league question → 7 calls/3 turns/14 s, correct. Fixed along the way: null market value read as
"worthless" → agent said drop Achane (IR) → tools now emit an explicit "unknown" string + prompt rule;
added bench marketValue to `get_lineup_advice` (7 → 4 tool calls). Full write-up, agent-vs-chatbot
explanation and presentation outline: **docs/agent.md**. 84 tests.
docs/agent.md also has the pipeline → agent history (8 stages) and a course-requirements checklist
from the Class 4 slides.
**Printout (Class 4 "make it say what it's doing"):** each turn prints 🧠 the model's one-line plan
(prompted), 🔧 its tool calls, ↳ a readable summary per result (`SUMMARIZE` in tools.ts; display
only). Chat page shows the same timeline. The printout exposed a misread → renamed lineup keys
`shouldStart/shouldSit` → `moveIntoLineup/moveToBench`; player search now ranks projected, active
players first. README gained "The agent" section (problem / how it works / how to run).
**Next steps** (full list in docs/agent.md): slide deck + timed rehearsal; demo anonymizing flag +
backup run; LLM-as-judge pass; agent eval set (final project); scheduled autonomous mode; deploy;
prompt caching; course repo. UI timeline not yet eyeballed in a browser (pane refused localhost).

## 2026-09-27 (latest) — trade ideas: near term vs rest of season

Trade finder now searches two windows: **near** (this wk + next 2) and **rest of season** (now →
league's last week: H2H = playoff final via `seasonEndWeek(playoff_week_start, playoff_teams)` → wk 17
for Escalated/Panini; no playoffs → 17). ROS uses this week's consensus + Sleeper weekly projections
for every later week (cached in-process 6h). Qualifying thresholds are per week (you ≥0.5/wk, them
≥1/3 wk), so 3-wk behaviour is unchanged. Every idea carries the same swap's gains on the other window
(`swapGains`); UI shows both side by side and flags "helps now, costs you later" / "slow burn".
Advisor prompt: prefer trades positive on both windows; weigh by situation (bubble/Guillotine →
near term, comfortable → ROS). Live: Escalated's #1 near-term idea (Achane+Smith→Gibbs) is −18.5 ROS
for you; Smith→Collins is + on both (advisor now picks it). Guillotine ROS: Etienne→M.Wilson+Winston
+52 ROS. 0.3-1.3s per league. 84 tests.

## 2026-09-27 (later) — trade finder, Generate-all, advisor structured outputs

- **Trade finder** (`lib/features/trade-finder.ts`, pure core tested; `scripts/trade-check.ts`):
  every 1-for-1 / 2-for-1 / 1-for-2 (no K/DEF) vs each league team; must be fair by market value
  (they get ≥90%, you pay ≤125%), raise YOUR optimal-lineup total over a 3-week horizon (this week's
  consensus + Sleeper's next 2 weeks, so byes/injuries count) by ≥1.5, and raise THEIRS by ≥1.
  Padded deals dropped; one offer per return package per partner; ~0.2-0.5s/league. League page
  "Trade ideas" section + advisor `tradeIdeas` (advisor now names real offers instead of vague
  archetypes). Guillotine currently has none (honest: no fair win-win exists).
- **Dashboard "Generate all N leagues"** button (`dashboard/GenerateAll.tsx`), parallel, per-league status.
- **Advisor → structured outputs** (`messages.parse` + `zodOutputFormat`), `max_tokens` 4000 → 16000,
  `stop_reason` max_tokens/refusal handled. Found via Generate-all: Escalated's longer plan hit the
  4000 cap (adaptive thinking shares it) → "Unterminated string in JSON". Route maxDuration 60 → 120.
- Regression tests for the bench-projection bug (`benchOf`/`toBenchEntries`) + `describeDvp`. 81 tests.

## 2026-09-27 — advisor check-in (`scripts/advisor-check.ts`) + fixes

Ran the real advisor (Sonnet 5) on all 3 leagues and reviewed it against its context:
- **BUG (since Phase 3): every bench player reached the advisor with proj 0** — `context.ts` looked
  bench players up in the *starting lineup*. Caused "drop Tre Tucker (0.0 proj)" (really 10.2) and
  "5 zero-projected bench RBs". Fixed via new `StartSitResult.players`; bench now also carries
  `marketValue` + `injuryStatus`.
- **Drops** were "lowest-projected bench player" → it cut injured-but-valuable players (Caleb
  Williams, Jonah Coleman). Now: lowest rest-of-season marketValue at a surplus position, never
  drop for a one-week injury if the value is meaningful.
- **DvP rank misread**: `oppRankVsPos: 1` read as "top-ranked defense" (it means allows the MOST).
  Now a plain-English `oppVsPosition` string.
- **Waved off free swaps** ("0.91 pts negligible") while claiming the lineup was optimal → prompt
  now requires naming every shouldStart/shouldSit swap.
Final run: all three plans grounded and correct.

## 2026-09-27 — backtest (`scripts/backtest.ts projections|matchup|faab`) + two corrections

- **Projections, 2026 wks 1-2 (453 player-weeks, all 4 sources):** 4-source trimmed blend MAE
  4.96 / pair-order 67.0% vs old Sleeper+ESPN 5.06 / 65.8% → keep. CBS alone best (4.58 / 70.9%)
  but its past-week pages may include post-kickoff updates; the backtest now prefers our stored
  pre-game snapshot when a week has all 4 sources (wk3+) — re-check CBS then before reweighting.
  Close pairs (<2 pts) ≈52-53% for every method. DEF: ESPN adds nothing measurable (n=63).
- **Matchup (DvP half), 2025 wks 3-17, 10.8k close calls:** projection favorite won 53.5%; when DvP
  favored the underdog, the underdog won only 47-48% at every edge threshold → **removed the
  close-call "matchup favors X" lean**; rating now from the Vegas implied total only, DvP shown as
  context. Advisor told not to move players on matchup. Vegas half untested (GameLine snapshots
  accumulate from wk3 — backtest later).
- **FAAB, 2025 replayed week by week with only prior data:** runner-up-based low end won ~3%
  (a listed player almost always draws a real bid) → **reverted low to median winning bid**:
  low wins 54-66%, high (p80) 78-86%. contestedShare kept as context.
- FFToday retry now 2 retries (4s, 10s) — back-to-back weekly pulls tripped its rate limit.

## 2026-09-26 (latest) — FAAB history from past seasons

`refreshWaiverHistory` now walks Sleeper's `previous_league_id` chain and stores past FAAB seasons
(fetched once — immutable; only the current season re-pulls). Escalated Calls 2024+2025 and Panini
2025 added (~466 / 220 claims vs 35 / 34); Panini 2024 skipped (rolling waivers, all $0 bids);
CS Guillotine is new this season. `WaiverClaim` gained `season`, `budget` (per season), `projAhead`.
- **Seasonal window:** past seasons only count within ±2 weeks of the current week — winning bids
  fall from ~4-7% of budget in wks 1-4 to ~0-2% by wk 9+ as budgets drain (checked on 2024/2025).
- **Tiering** uses max(claim-week proj, mean of next 2 weeks) — catches role-change adds (Dobbins
  4.9 → 11.2). Today's FantasyCalc value is only used for current-season claims.
- Escalated's starter tier is genuinely pricey early (Stafford $124, Mayfield $102, Dobbins $100),
  which made the "hot marginal → high end" rule suggest $100 for a ~1 pt upgrade → changed to the
  3/4 point of the range.

## 2026-09-26 (later) — FAAB: losing bids + demand signal

Losing bids showed most claims are uncontested (Escalated 12%, Panini 47%, Guillotine 63% — the
eliminated-roster frenzies) and winners routinely overpay the runner-up (Saylors $101 vs $6). So the
winning bid measures the most *committed* manager, the runner-up measures *casual* interest:
- **low** = median of "beat the runner-up" (runner-up + $1; $0 if uncontested) — often $0 now,
  which matches the data (all 3 leagues have `waiver_bid_min` 0; ties go to waiver priority).
- **high** = p80 winning bid (unchanged).
- `claimSamples()` groups raw claims per (week, player); all-failed groups carry no price signal.
- Range carries `contestedShare` (shown on hover, passed to the advisor).
- **Hot** = in Sleeper's top-50 trending adds (48h, `getTrendingAdds`) → expect a committed bidder:
  a hot *marginal* upgrade bids the high end; depth stays low (fine to lose him).
Known quirk: tier high ends aren't monotonic (e.g. Escalated flex high $41 > pooled starter high
$31) — carrying highs upward spread outliers, so left as-is.

## 2026-09-26 — FAAB bids calibrated on real league bids

The old `faabSuggestion` bid a flat % of *remaining* budget by projection tier (45% for 15+ proj)
and ran ~10-15x above what Alex's leagues actually pay for streamers (e.g. Deshaun Watson cleared at
$17 in CS Guillotine vs ~$280 suggested). Replaced with `lib/features/faab.ts` (pure, tested) +
`lib/ingest/waiver-history.ts` + `WaiverClaim` model (every Sleeper waiver claim, won + failed,
stamped with the Sleeper projection for that week; auto-refreshed when >12h old from
`waiverTargets`).
- Tier = higher of market-value tier and projection tier (QB shifted down 4 pts in 1-QB leagues);
  DEF/K own tier. Prices in % of STARTING budget.
- Range per league+tier: low = median winning bid, high = p80 (p90 was dominated by one-off
  overpays). <3 own samples -> pooled across the user's leagues, each sample normalized by its own
  league's spend factor, then rescaled to the target league (without that, Panini's $76 hype buy
  inflated Guillotine's ranges). Going rate (low) is monotonic across tiers; high is not (carrying
  highs upward spread handcuff-panic outliers into every tier).
- Bid = high if he clearly starts for you (≥3 pts over weakest eligible starter), midpoint if a
  marginal upgrade, low if depth. `scripts/faab-check.ts` prints ranges per league.

## 2026-09-26 — opponent-aware start/sit + roster/DEF cleanups

- **Opponent context** (`lib/features/opponent.ts`, `lib/ingest/opponent.ts`, models `GameLine` +
  `DefenseVsPosition`): each lineup player gets opponent, Vegas implied team total (Odds API
  spreads+totals, one 2-credit call per slate; DEF uses the *opponent's* implied), and PPR points the
  opponent allows to that position (Sleeper weekly stats, shrunk toward league avg with K=2 games).
  Blended into an edge → great/good/neutral/hard/tough tag on the league page (hover = numbers).
  **Not applied to projections** (sources already price matchups → double count); it's the
  **tiebreaker on close calls** (`lean` when edges differ ≥6%) + advisor context/prompt rule.
  Freshness: `startSitForTeam` calls `ensureOpponentDataFresh` (12h) + daily `refresh-opponent` cron.
  Odds budget: ≤2 lines refreshes/day ≈ ≤120 credits/mo + props ~258 → ≤~380 of 500.
  `scripts/opponent-check.ts` = live refresh + sample.
- **Dashboard** now also re-syncs stale (>5 min) Sleeper rosters (same helper as the league page).
- **ESPN D/ST** joins the DEF consensus: resolved by nickname (`teamByNickname`), rescaled onto
  Sleeper's scale by the week's median ratio (`scaleToReference`; raw ESPN DEF ≈0.8× Sleeper,
  Spearman 0.85). DEF is now 2-source.

## 2026-09-25 — multi-source projections (4-source consensus)

Consensus now blends **Sleeper + ESPN + CBS + FFToday** (trimmed mean drops min/max at 3+ sources).
Week 3 live: 260 players have all 4 sources, 76 have 3; every non-DEF starter across the 3 leagues
is 4-source (was ≤2). New: `lib/projections/cbs.ts`, `lib/projections/fftoday.ts` (pure HTML
parsers + fetch), `lib/projections/scraped.ts` (shared row → sleeperId via name+pos+team, then
name+pos). `scripts/projections-check.ts` refreshes and prints each source's median ratio vs Sleeper
per position (all 0.88–1.12 now). 52 tests.
- **FantasyPros dropped:** it now shows only the top 10 per position when logged out.
  NFL.com's research page redirects to news. FFToday took the 4th slot.
- **Scoring gotchas found by the ratio check:** CBS + FFToday score passing TDs at 6 pts (all our
  leagues + Sleeper/ESPN use 4) → QB lines rescored `fpts − 2 × passTD`. CBS DST runs ~1.5× Sleeper,
  so CBS DST is skipped (DEF stays Sleeper-only). FFToday K is PosID 80 (unknown PosIDs silently
  serve the QB page). FFToday 403s parallel bursts → fetched sequentially (~10s total).
- A failed/empty scrape keeps the previous rows for that source instead of wiping them.
- **Also fixed:** `refreshTradeValues` crashed (P2002) when a player entered FantasyCalc's list while
  still holding a `derived` row for that format — colliding derived rows are now cleared first.

## Current state — 2026-09-22 (roster outlook: byes + thin positions; uncommitted)

**Working & verified live on 3 real Sleeper leagues** (amiller180): rosters, **start/sit** (optimal
lineup, injury-aware), **waivers + FAAB sizing** (injury-aware), **trade analyzer**, **injuries**
(badges + alerts), **matchups** (proj vs live + win %, H2H leagues only), **Guillotine survival**
(rank / cushion / survive % + full standings strip; also fed to the advisor), **roster outlook**
(upcoming bye crunches + thin positions; also fed to the advisor). SQLite local; dev on port 3005
(`npm run dev -- -p 3005`). 36 unit tests, tsc + lint clean. Not deployed (local only).

**Built but not yet running:** the **AI advisor** (Phase 3) — one-click prioritized moves per league,
model selectable (Sonnet 5 default / Opus 5 / Haiku 4.5). It only needs `ANTHROPIC_API_KEY` in `.env`
to run; everything else is wired and typechecked.

**Blocked (external):** **Yahoo** — OAuth works but Yahoo's Fantasy API now requires manual approval
(applied for? no). Do NOT re-debug the 403; it's Yahoo's gate. Code is ready if/when approved.

**Resume-here next steps, rough priority:**
1. **Finish Phase 3** — add `ANTHROPIC_API_KEY`, restart, click Generate on a league, confirm the
   JSON parses and the moves are sensible (dashboard digest then populates). Likely small follow-ups:
   prompt tuning, a "generate all leagues" button, token/cost estimate.
2. **Key-free extensions:** Phase 4 **YouTube** news (no key) + Reddit later (free Reddit app);
   **deeper trade values** (2nd source so deep-league players aren't blank); ~~Guillotine survival
   view~~ **DONE 2026-09-21**; **deploy to Vercel + Neon** (phone use — switch Prisma provider to
   postgres + directUrl).
3. **Yahoo** — only if approved at sports.yahoo.com/developer/access (submit the existing Client ID).

Handy scripts: `npm run probe` (source health), `scripts/connect-sleeper.ts <user>`,
`scripts/phase2-check.ts` (refresh projections/values + print start/sit), `scripts/sync-players.ts`
(refresh catalog incl. injuries).

## 2026-09-22 — Roster outlook: bye-week crunches + thin positions (key-free)

Forward-looking roster construction: which upcoming week leaves a starting slot unfilled (byes), and
where the roster is thin right now.
- Bye source: new `getSchedule(season)` in `lib/sleeper.ts` (api.sleeper.com/schedule/nfl/regular/
  {season}, memoized per season). A team's bye = the week it plays no game.
- `lib/features/roster.ts` (pure cores unit-tested): `byeWeekByTeam(games)`; `computeByeOutlook`
  (future weeks with a rostered player on bye + which starting slots can't be filled — reuses the real
  `optimizeLineup` with equal projections purely for fillability); `computeThinPositions` (a base
  position with rostered count ≤ its *dedicated* starting slots, i.e. no bench behind the starters;
  FLEX/SUPER_FLEX don't inflate any single position's need). `rosterOutlook(teamId)` wraps it (skips IR
  players). +4 tests (36 total).
- Surfaced: "Roster outlook" section on the league page (next bye crunch warning, thin positions,
  upcoming byes with unfilled slots); fed into advisor context (`outlook`) + a prompt rule (shore up
  thin spots / name the bye-crunch week); prints in the trace GATHER stage.
- Verified live: CS Guillotine (deep) → no crunch, correctly groups DET's wk6 bye (Goff/Jefferson/
  Hockenson); Panini CS → thin QB/TE, wk5 DEF crunch; Escalated Calls → thin QB/TE, wk7 TE crunch.

## 2026-09-22 — Injury-aware waivers/values + survival fed to the advisor (key-free)

**#1 Injury gate shared across features.** New `lib/features/injury.ts` (`UNAVAILABLE_STATUS`,
`isUnavailable`, `injuryAdjustedProj`) — start/sit now imports it instead of defining the set locally.
Waivers gate a ruled-out player's projection to 0 (they sink out of the ranked targets, matching
start/sit) and expose `injuryStatus` (badged in the waiver table; Questionable stays visible).
Derived values skip UNAVAILABLE players in both calibration and gap-fill, so we don't invent a value
for a ruled-out player from a projection we'd otherwise zero. Advisor context waiver targets carry
`injuryStatus` too. +2 tests (32 total).
  - **Finding:** the earlier "Watson as top waiver/derived value" was a *red herring* — Sleeper reports
    `injuryStatus = null` for him even after a fresh `sync-players` (884 injured now), and he has a real
    13.13 projection, so he's genuinely an un-rostered projectable QB, correctly NOT gated. Live check:
    **zero** ruled-out free agents in the CS Guillotine pool carry a nonzero projection — the projection
    sources already suppress Out players — so the gate is mainly a consistency *safeguard* + the badge.

**#2 Guillotine survival polish.** `buildLeagueContext` now includes a `survival` block for
play-the-field leagues (rank, cushion, elim line, on-the-block, survivalProb), and the advisor system
prompt has a Guillotine rule: no H2H opponent, maximize this week's total, raise urgency as the
cushion shrinks. Survival also prints in the trace GATHER stage. League page renders a **full
standings strip** under the survival banner (all 15 teams, safest→on-the-block, you highlighted).
Verified live: `context.survival` = rank 4/15, +25.8 cushion, elim 90.57 (J0nnyBgood), 95.7% survive.

## 2026-09-22 — Advisor terminal trace (for demos/teaching)

Narrates the advisor agent's run to the **server console** (terminal running `npm run dev`) — nothing
in the UI. `lib/agent/trace.ts` prints three labeled stages: ① GATHER (the grounded context — optimal
lineup, injuries, waiver targets, FAAB — "all the model gets to see"), ② REASON (**the model's own
thinking blocks**, which advisor.ts previously discarded — now captured from `response.content` where
`type === "thinking"` and printed before dropping), ③ DECIDE (final prioritized moves + token usage +
elapsed time). Wired: `traceStart`/`traceGather` in the recommendations route, `traceReason`/
`traceDecide` in `generateRecommendations`. Toggle via `ADVISOR_TRACE` (1 force on / 0 off; on by
default in dev). GATHER works with no API key; REASON/DECIDE need `ANTHROPIC_API_KEY` (the real Claude
call). tsc + lint clean, 30 tests pass.

## 2026-09-22 — Deeper trade values (projection-derived gap-fill; key-free)

FantasyCalc only ranks ~199 players/format (confirmed: `limit` param doesn't lift it — those are the
actively-traded players), so deep-league players (15-team SF) showed blank/zero value in waivers +
trades. Added a **second value source: projection-derived estimates calibrated to FantasyCalc's own
scale**, so every projected skill player gets a value.

- `lib/values/calibrate.ts` (pure, unit-tested): `fitPowerLaw` = OLS of ln(value) on ln(proj) →
  value ≈ a·projᵇ; `fitValueModels` fits **one curve per position** (positional scarcity falls out of
  the market data — a 15-pt RB > 15-pt QB in 1QB) with a **global fallback** for thin positions;
  `predictValue` floors at 1. Needs ≥4 spread points to fit a position, else falls back.
- `lib/ingest/derived-values.ts` `refreshDerivedValues(ctx)`: calibrates on players that have BOTH a
  FantasyCalc value and a current-week consensus projection, then **gap-fills** projected QB/RB/WR/TE
  with no FantasyCalc row. Stored in the same `TradeValue` table as `source="derived"` (K/DEF left
  blank — no market to calibrate). Migration `trade_value_source` adds `source` (default
  "fantasycalc"); FantasyCalc ingest now tags/clears only its own rows, so the two sources coexist
  under the existing `@@unique(sleeperId, format)`.
- Wired: `refresh-trade-values` cron runs market then derived; `refreshTradeValuesForUser` too.
- Readers surface it: waivers `valueEstimated`, trade `estimated` (vs truly `missing`). UI shows a
  `~` prefix for estimates (waiver table + trade sides) and the trade warning distinguishes
  "estimated → approximate" from "no value → floor". +5 calibrate tests (30 total).

## 2026-09-21 — Guillotine survival view (DONE, verified live; key-free)

Fills the gap the matchup banner leaves in play-the-field (Guillotine) leagues, where there's no
head-to-head opponent so the matchup banner correctly hides.

- `lib/features/survival.ts`:
  - `getSurvival(teamId, week?)` (DB wrapper, Sleeper-only). **Guillotine detection** = fetch the
    week's matchups; if no `matchup_id` pairs two rosters it's play-the-field → compute; if any
    pairs (H2H) or there are no rows → return `null` (banner hides). Projects every active team's
    total from its set starters via the same consensus blend matchup uses; eliminated teams (no set
    starters → 0) drop out.
  - `computeSurvival(week, teams)` (pure, unit-tested): ranks by projection, finds the elimination
    line (lowest active proj = "on the block"), and a **cushion** = points above safety (margin over
    the block if you're clear; negative deficit up to the second-lowest if *you're* on the block).
  - `survivalProbability(myProj, others, σ=27)` = 1 − P(you post the strict low score), via numeric
    integration ∫ f_me(x)·∏ P(Xⱼ>x) dx (per-team σ=27, i.e. matchup's combined 38/√2). Deterministic.
- UI: survival banner on the league page (`app/(app)/league/[id]/page.tsx`) — Week, survive %,
  projected/live, rank N of M, cushion above/below the line, elim line + who's on the block.
- 7 new unit tests (`tests/survival.test.ts`); one caught a real modeling bug (cushion is 0, not
  negative, when you're last unless you measure to the second-lowest — fixed).

**Verified live (Week 2, real DB + Sleeper API):** CS Guillotine (15-team) → rank 4/15, proj 116.37,
cushion +25.8 over elim line 90.57 (J0nnyBgood), 96% survive. Panini CS & Escalated Calls (H2H) →
`null` (correctly not applicable). tsc + lint clean, 25 tests pass.

## 2026-09-20 — Injuries + matchups (DONE, verified live; key-free)

Two Sleeper-native, no-API-key features while the Anthropic key is pending.

**Injuries & status**
- Captured `injury_status` from the Sleeper catalog (already downloaded) → `Player.injuryStatus`
  (migration `player_injury_status`); `syncPlayerCatalog` now refreshes it. Re-sync populated 722
  currently-injured players.
- Start/sit is injury-aware: `UNAVAILABLE_STATUS` (Out/Doubtful/IR/PUP/Sus/NA/DNR/COV) players are
  projected 0 so the optimizer benches them (surfacing as a swap); `startSitForTeam` returns
  `injuryAlerts` (rostered players with a designation, starters first).
- UI: shared `components/InjuryBadge.tsx` (Q amber, else red) on the start/sit lineup + dashboard
  rosters; an injury-alert banner on the league page. Advisor context now includes `injuries` and
  the system prompt tells it to act on them.

**Matchups / opponent**
- `lib/features/matchup.ts` `getMatchup(teamId, week)` — groups Sleeper matchups by `matchup_id`,
  finds the opponent, computes each side's projected score from set starters' consensus projections,
  reads live `points`, and a win probability (normal model, combined stdev ~38).
- UI: a matchup banner on the league page (my proj/live vs opponent proj/live + win %).

**Verified live (Week 2):** Escalated Calls (14-team H2H) shows "Manufactured Damage 131.88 proj /
22.5 live vs Expired 2023 Wemby 132.82, 49% win"; PUP Zach Charbonnet flagged + benched by the
optimizer; Ladd McConkey (Q) badged in CS Guillotine's lineup. tsc clean, 18 tests pass.

**Note:** CS Guillotine is a Guillotine format (no head-to-head — play the field, low scorer
eliminated), so the matchup banner correctly hides there. Future: show "projected total vs the
survival line" for Guillotine leagues instead.

## 2026-09-20 — Phase 3: AI advisor agent (BUILT; needs ANTHROPIC_API_KEY to run)

Reframed from a chatbot (user's call) to a proactive **advisor agent**: one click generates a
prioritized list of concrete moves for a league — start/sit, waiver adds (with FAAB + who to drop),
and trade angles — grounded strictly in the numbers we already compute.

**Built**
- `lib/agent/context.ts` — `buildLeagueContext(teamId)` assembles a compact JSON context (league
  format, optimal lineup + deltas from `startSitForTeam`, bench, waiver targets from `waiverTargets`,
  FantasyCalc values). This is the only thing the LLM sees.
- `lib/agent/advisor.ts` — `generateRecommendations(context, model)` calls Claude (Anthropic SDK)
  with a strict system prompt (advise-only, no invented injuries/news, output JSON only) and parses
  the moves. **Model is selectable**: `ADVISOR_MODELS` = Sonnet 5 (default) / Opus 5 / Haiku 4.5;
  `DEFAULT_ADVISOR_MODEL = claude-sonnet-5`; adaptive thinking on Sonnet/Opus, skipped on Haiku.
- `Recommendation` Prisma model (migration `recommendations`) caches a report per team+season+week
  (summary + moves JSON + which model). Regenerated on demand via "Refresh".
- `app/api/recommendations/route.ts` (POST {teamId, model}) — auth + ownership check, validates the
  model against the allowlist, builds context, generates, upserts, returns.
- UI: `league/[id]/Recommendations.tsx` — model dropdown + Generate/Refresh, renders prioritized
  moves with type/confidence badges; wired into the league page as the headline section. Dashboard
  now shows a cross-league "This week's moves" digest from cached recommendations.
- Upgraded `@anthropic-ai/sdk` 0.40 → 0.127 (needed for claude-sonnet-5/opus-5 + adaptive thinking).

**Verified:** tsc clean; UI renders (model picker: Sonnet 5 default, Opus 5, Haiku 4.5 + Generate).
**NOT verified live** — no `ANTHROPIC_API_KEY` set yet. To finish: add the key to `.env`, restart,
click Generate on a league, confirm the JSON parses and the moves are sensible. Errors surface
cleanly (missing-key path returns a clear message).

**Cost note:** Sonnet 5 ≈ $2/$10 per MTok; a generation is ~1–2k in + ~1k out (a cent or two).
Opus 5 is sharper/pricier, Haiku 4.5 cheapest.

## 2026-09-20 — Yahoo connect: BLOCKED by Yahoo's new API approval gate

Attempted to connect Yahoo live. OAuth works end-to-end (auth → code → token exchange succeeds,
tokens saved). But **every Fantasy API call returns 403 "This application is not authorized to use
the Fantasy Sports API."**

Root cause is external: **as of 2026-07-22 Yahoo removed self-serve Fantasy Sports API access.**
`developer.yahoo.com/fantasysports` now redirects to `sports.yahoo.com/developer` — a manual
apply-and-review approval program. A freshly created app (with Fantasy Sports–Read checked) is NOT
provisioned for the API until Yahoo approves it. Nothing in the app settings fixes this; editing an
existing app to add the permission also doesn't help.

**Status:** our code is correct and ready. To use Yahoo, Alex must apply at
`sports.yahoo.com/developer/access/` (include the existing Client ID) and wait for approval; once
approved the existing flow should work with no code change.

**Work done this session (kept, unblocked-ready):**
- Replaced the `yahoo-fantasy` npm package (fails to load under Next 16 Turbopack:
  "Failed to load external module … Function.prototype.apply was called on undefined") with a direct
  REST client `lib/yahoo/api.ts` + rewritten `lib/yahoo/ingest.ts` (parses Yahoo's nested JSON;
  maps Yahoo slot labels W/R/T→FLEX, Q/W/R/T→SUPER_FLEX; derives ppr from stat_id 11, numQbs, FAAB).
  Removed the dependency, its `.d.ts`, and the `serverExternalPackages` entry.
- Local HTTPS dev for the OAuth redirect: self-signed cert in `/certs` (gitignored, generated with
  openssl — `next dev --experimental-https` hung on mkcert's CA-install prompt), `npm run dev:https`,
  and a `fantasy-agent-https` launch config. Redirect URI = `https://localhost:3005/api/yahoo/callback`.
- A yahoo Connection row with valid tokens now exists (tokens save before ingest); it has no leagues
  until API access is granted. `refreshYahooLeagues(connectionId)` can be re-run then.

## Roadmap & next steps

**Done so far (Phases 0–2):** a working, advise-only decision tool. Connect Sleeper by username →
your leagues/rosters import; the app shows an optimal start/sit (from a Sleeper+ESPN projection
consensus), waiver targets with suggested FAAB bids, and a trade analyzer valued for each league's
exact format. Verified live on 3 real leagues. Yahoo read-only OAuth is built but untested.

**Immediate next — finish Phase 3 (advisor agent is BUILT, not yet run)**
- Add `ANTHROPIC_API_KEY` to `.env`, restart, and click **Generate** on a league to verify the
  advisor end-to-end (JSON parses, moves are sensible, dashboard digest populates). Note: the design
  changed from a chatbot to a proactive advisor — it hands you prioritized moves, you don't ask it
  questions. Model is selectable (Sonnet 5 default / Opus 5 / Haiku 4.5).
- Likely follow-ups once it runs: tune the system prompt, add a "generate all leagues" action on the
  dashboard, and show a rough token/cost estimate.

**Phase 4 — community context (Reddit + YouTube)**
- `lib/reddit.ts` (free "script" app) pulls r/fantasyfootball injury/news/start-sit threads;
  `lib/youtube.ts` (`youtube-caption-extractor`, no key) pulls transcripts from chosen channels.
- Match items to rostered/waiver players → `NewsItem` rows → a `search_news` tool + news chips on
  the start/sit and waiver cards.

**Phase 5 — later**
- Player betting props (The Odds API, reuse pickem's `lib/odds.ts` pattern) as a start/sit signal.
- X/Twitter (metered) and podcast transcription (Whisper). Yahoo *write* actions stay out of scope
  (advise-only).

**Quality/coverage improvements worth doing (independent of phases)**
- **Deeper trade values:** FantasyCalc returns ~196 players/format, thin for a 15-team SF league.
  Add a second value source (KeepTradeCut / DynastyProcess) or fall back to projection-based value
  so waiver/trade coverage isn't sparse.
- **Opponent/matchup context:** ingest weekly matchups (`getMatchups`) and defense-vs-position so
  start/sit can factor the actual opponent, not just projection.
- ~~**CBS + FantasyPros consensus**~~ **DONE 2026-09-25** as CBS + FFToday (FantasyPros is login-gated).
- **Scoring dimension:** projections are ingested as full-PPR (all current leagues are PPR); add a
  half/std dimension if a non-PPR league is ever added.
- **Yahoo:** register a Yahoo app and verify `refreshYahooLeagues` extractors vs live JSON (the ppr
  derivation from stat modifiers is a placeholder).
- **Deploy:** move to Vercel + Neon (switch Prisma provider to `postgresql` + `directUrl`) so it's
  usable from a phone during games; the Vercel crons in `vercel.json` then run automatically.
- **Duplicate-name hardening:** the catalog has same-name players (two "Kenneth Walker"); the UI is
  safe (keys off roster sleeperId) but the name+pos projection fallback could be tightened.

## 2026-09-19 — Phase 2 decision engine (DONE, verified on real leagues)

**Built**
- Ingest: `lib/ingest/projections.ts` (Sleeper + ESPN → Projection rows) and
  `lib/ingest/trade-values.ts` (FantasyCalc per league format). ESPN adapter gained a name+pos
  fallback → resolved rows jumped **151 → 508** (unresolved 395 → 38).
- Features: `lib/features/eligibility.ts` (slot rules), `startsit.ts` (greedy optimal lineup +
  swaps + close calls), `waivers.ts` (free-agent ranking + `faabSuggestion` bid sizing),
  `trade.ts` (`scoreTrade` + `evaluateTrade`, with a missing-value warning).
- UI: `/league/[id]` page — start/sit, waiver table (FAAB $), and interactive TradeAnalyzer
  (client) + `evaluateTradeAction`. Dashboard league names now link here.
- Cron: `/api/cron/refresh-{players,projections,trade-values,my-leagues}` (CRON_SECRET-guarded).

**Verified live (season 2026, wk 2, real leagues)**
- `scripts/phase2-check.ts`: all 3 teams get sensible start/sit. Consensus *corrected* a call
  (single-source said start Pierce; 2-source says Etienne is right → lineup already optimal).
- Waivers: ranked with FAAB $ (e.g. 15-team QB add $280), trend arrows for risers.
- Trade UI click-through: give K.Walker (6788) for Travis Hunter (23) → "Strongly favors them
  −100%". Real values resolve; duplicate-name catalog entries (two "Kenneth Walker") don't affect
  the UI since it keys off the roster's sleeperId (8151), not name.
- Cron guard: 401 without secret, 200 with (392 value rows).
- 18/18 unit tests pass (added optimizeLineup, faabSuggestion, scoreTrade); `tsc` clean.

**Notes / TODO**
- FantasyCalc returns ~196 players/format → deep-league players (esp. 15-team SF) can lack a trade
  value; waiver "value" and trade sides show "—"/"no value", and the trade verdict now warns when a
  side has a missing value (counts it as 0 = a floor). Projections/start-sit unaffected.
- Projections ingested as full-PPR (all Alex's leagues are PPR). Half/std would need a scoring dim.
- Name+pos resolver is a fallback only (primary = espnId / roster sleeperId), low dup-name risk.

## 2026-09-19 — Phase 1 league connect + roster ingest (Sleeper DONE, Yahoo built/untested)

**Built**
- Canonical player sync + resolver: `lib/players.ts` (`syncPlayerCatalog`, `ensureCatalogFresh`,
  `playerDetailMap`, `buildResolver` for Yahoo yahoo_id + name+pos fallback, `normalizeName`).
- Sleeper ingest: pure transforms `lib/ingest/sleeper-transform.ts` (`parseLeagueSettings`,
  `starterSlots`, `rosterToSpots`) + DB layer `lib/ingest/sleeper.ts` (`connectSleeper`,
  `refreshSleeperLeagues`). Derives ppr/numQbs(SF)/FAAB/numTeams; my-team = owner_id match.
- Yahoo (read-only): `lib/yahoo/oauth.ts` (auth URL / code exchange / refresh, scope `fspt-r`) +
  `lib/yahoo/ingest.ts` (`refreshYahooLeagues` via `yahoo-fantasy`, token auto-refresh, defensive
  extractors) + routes `/api/yahoo/start` & `/api/yahoo/callback`. Ambient types in
  `types/yahoo-fantasy.d.ts`. **Untested until real Yahoo app creds exist.**
- UI: `ConnectPanel.tsx` (Sleeper username form + refresh via server actions in `dashboard/actions.ts`;
  Yahoo connect button, gated on YAHOO_CLIENT_ID) + dashboard renders my roster (starters by slot +
  bench) per league with parsed settings badges.
- Added `next-auth.d.ts` (session.user.id typing, same as pickem).

**Verified**
- 10/10 unit tests pass (`npm test`): settings parsing (PPR/half/std, superflex→numQbs2, FAAB),
  starter-slot filtering, roster→spots (slot alignment, empty "0" skip, bench, unknown-player
  fallback), consensus blend (single/avg/trimmed-mean/grouping).
- `npx tsc --noEmit` clean across the whole app (incl. Yahoo code).
- DB→UI rendering proven with `scripts/fixture-ingest.ts` (sample PPR league) → dashboard shows
  starters/bench correctly, no console errors; screenshot taken; fixture then cleared.

**Not yet done / next**
- Live Sleeper connect against a real username (user chose "build generically" — no username given).
  Ready to run the moment a username is entered in the UI or `connectSleeper` is called.
- Yahoo end-to-end needs the user to register a Yahoo app (client id/secret + redirect URI
  http://localhost:3000/api/yahoo/callback) — then verify `refreshYahooLeagues` extractors vs live
  JSON (ppr from stat modifiers is a placeholder 0.5).
- Matchups ingestion (getMatchups) not yet wired to DB — deferred to Phase 2 where start/sit needs it.

## 2026-09-19 — Phase 0 scaffold + data-layer probe (DONE)

Stood up the app mirroring `pickem`'s stack (Next.js 16, Prisma 6, NextAuth v5, Tailwind v4).

**Built**
- Config + app shell: login page (credentials), server-rendered `/dashboard` behind `requireUser`,
  `/api/auth/[...nextauth]`, single-user `scripts/seed.ts`.
- Prisma schema (SQLite dev): `User, Connection, League, Team, RosterSpot, Player, Projection,
  TradeValue, NewsItem`. Canonical `Player` keyed by `sleeperId`; ESPN/Yahoo ids carried for joins.
- Credential-free data clients: `lib/sleeper.ts` (accounts/leagues/rosters/matchups/catalog/
  projections), `lib/fantasycalc.ts` (trade values), `lib/projections/espn.ts` (kona_player_info),
  `lib/projections/consensus.ts` (trimmed-mean blend), `lib/http.ts`.
- `scripts/probe.ts` (`npm run probe`) — live health check of all three sources + the joins.

**Probe results (season 2026, wk 2), verified live**
- Sleeper catalog: 12,228 entries → 11,988 canonical; 6,732 w/ espn_id, 6,746 w/ yahoo_id.
- FantasyCalc→catalog join: **196/196 resolve** on `sleeperId`. Airtight.
- Sleeper projections: 1,025 rows. ESPN projections: 546 weekly, **151 resolved via espn_id**.
- Consensus: 114 players blended (Sleeper+ESPN), small spreads (studs agree within ~0.6–2.6).
- End-to-end: login → JWT session → dashboard renders. Screenshot captured.

**Known refinement (Phase 2):** ESPN espn_id join is low (151/546) — top players all resolve (they
carry the consensus) but the tail doesn't. Add a name+position fallback for players whose Sleeper
catalog espn_id is missing/mismatched to lift resolution.

**Decisions**
- Provider = SQLite locally for zero-setup verification; documented the switch to Neon Postgres
  (provider + directUrl) for prod in `schema.prisma` / `.env.example`.
- Added a `fantasy-agent` config to `apps/.claude/launch.json` (session root is `apps/`), port 3005
  so it doesn't collide with pickem on 3000.

**Next (Phase 1):** Sleeper connect (username → leagues/rosters) + Yahoo OAuth read connect; ingest
rosters/matchups into the DB; render real rosters on the dashboard.
