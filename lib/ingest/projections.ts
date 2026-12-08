// Ingest weekly projections from every source into the Projection table. The
// consensus blend happens at read time (lib/projections/consensus.ts).
//
// All of Alex's leagues are full-PPR, so we ingest PPR points. A half/std league
// would want its own scoring dimension — noted for later.

import { prisma } from "@/lib/db";
import { kickedOffTeams, allKickedOff } from "@/lib/ingest/freeze";
import { refreshGameLines } from "@/lib/ingest/opponent";
import { getProjections, getNflState } from "@/lib/sleeper";
import { getEspnProjections } from "@/lib/projections/espn";
import { getCbsProjections } from "@/lib/projections/cbs";
import { getFftodayProjections } from "@/lib/projections/fftoday";
import type { ScrapedProjection, ScrapedResult } from "@/lib/projections/scraped";
import { scaleToReference } from "@/lib/projections/consensus";
import { ensureCatalogFresh, normalizeName } from "@/lib/players";
import type { ProjectionRow } from "@/lib/types";

export interface ProjectionsIngestSummary {
  season: number;
  week: number;
  sleeper: number;
  espn: number;
  espnUnresolved: number;
  cbs: number;
  cbsUnresolved: number;
  fftoday: number;
  fftodayUnresolved: number;
}

async function replaceSource(
  source: string,
  season: number,
  week: number,
  rows: ProjectionRow[],
  validIds: Set<string>,
  frozenIds: Set<string> = new Set(),
) {
  // Players whose game already kicked off keep their stored pre-game row.
  const clean = rows.filter((r) => validIds.has(r.sleeperId) && !frozenIds.has(r.sleeperId));
  await prisma.projection.deleteMany({ where: { source, season, week, sleeperId: { notIn: [...frozenIds] } } });
  if (clean.length > 0) {
    await prisma.projection.createMany({
      data: clean.map((r) => ({
        sleeperId: r.sleeperId,
        source,
        season,
        week,
        points: r.points,
      })),
    });
  }
  return clean.length;
}

export interface SourceFetch {
  validIds: Set<string>;
  sleeper: ProjectionRow[];
  espn: ProjectionRow[]; // DEF already rescaled onto Sleeper's scale
  espnUnresolved: number;
  cbs: ScrapedResult;
  fftoday: ScrapedResult;
}

// Fetch every source for one week and resolve rows to sleeperIds, without
// touching the DB. Shared by the ingest and the backtest.
export async function fetchAllSources(s: number, w: number, ppr = 1): Promise<SourceFetch> {
  // Only keep projections for players we actually have (FK safety).
  const players = await prisma.player.findMany({
    select: { sleeperId: true, espnId: true, name: true, position: true, nflTeam: true },
  });
  const validIds = new Set(players.map((p) => p.sleeperId));
  const espnToSleeper = new Map<string, string>();
  const namePos = new Map<string, string>();
  const namePosTeam = new Map<string, string>();
  for (const p of players) {
    if (p.espnId) espnToSleeper.set(p.espnId, p.sleeperId);
    namePos.set(`${normalizeName(p.name)}|${p.position}`, p.sleeperId);
    if (p.nflTeam) namePosTeam.set(`${normalizeName(p.name)}|${p.position}|${p.nflTeam}`, p.sleeperId);
  }
  const namePosResolver = (name: string, position: string) =>
    namePos.get(`${normalizeName(name)}|${position}`) ?? null;
  // Scraped sources (no ids): team disambiguates duplicate names; fall back to
  // name+pos for players whose catalog team is stale. DEF ids are team abbrevs.
  const scrapedResolver = (p: ScrapedProjection) => {
    if (p.position === "DEF") return p.team && validIds.has(p.team) ? p.team : null;
    const key = `${normalizeName(p.name)}|${p.position}`;
    return (p.team && namePosTeam.get(`${key}|${p.team}`)) || namePos.get(key) || null;
  };
  const emptyScraped: ScrapedResult = { rows: [], fetched: 0, unresolved: 0 };

  const [sleeperRows, espnRes, cbsRes, fftRes] = await Promise.all([
    getProjections(s, w, ppr).catch(() => [] as ProjectionRow[]),
    getEspnProjections(s, w, ppr, espnToSleeper, 600, namePosResolver).catch(() => ({
      rows: [] as ProjectionRow[],
      unresolvedEspnIds: 0,
      fetched: 0,
      matchedProjection: 0,
    })),
    getCbsProjections(s, w, scrapedResolver).catch(() => emptyScraped),
    getFftodayProjections(s, w, scrapedResolver).catch(() => emptyScraped),
  ]);

  // ESPN's D/ST scoring runs well below Sleeper's; keep its ranking, use Sleeper's scale.
  const defIds = new Set(players.filter((p) => p.position === "DEF").map((p) => p.sleeperId));
  return {
    validIds,
    sleeper: sleeperRows,
    espn: scaleToReference(espnRes.rows, sleeperRows, defIds),
    espnUnresolved: espnRes.unresolvedEspnIds,
    cbs: cbsRes,
    fftoday: fftRes,
  };
}

// sleeperIds of players whose NFL game this week has already started (DEF ids are
// team abbrevs, so they match by id too). Loads the week's game times first if
// we have none; a failure there just means nothing is frozen.
async function kickedOffPlayerIds(season: number, week: number): Promise<Set<string>> {
  let lines = await prisma.gameLine.findMany({ where: { season, week }, select: { team: true, commenceTime: true } });
  if (lines.length === 0) {
    await refreshGameLines(season, week).catch(() => undefined);
    lines = await prisma.gameLine.findMany({ where: { season, week }, select: { team: true, commenceTime: true } });
  }
  const teams = kickedOffTeams(lines);
  if (teams.size === 0) return new Set();
  const players = await prisma.player.findMany({ where: { nflTeam: { in: [...teams] } }, select: { sleeperId: true } });
  return new Set([...players.map((p) => p.sleeperId), ...teams]);
}

export async function refreshProjections(
  season?: number,
  week?: number,
  ppr = 1,
): Promise<ProjectionsIngestSummary> {
  await ensureCatalogFresh();
  const state = season && week ? null : await getNflState();
  const s = season ?? Number(state!.season);
  const w = week ?? (state!.week > 0 ? state!.week : 1);

  const f = await fetchAllSources(s, w, ppr);
  const frozenIds = await kickedOffPlayerIds(s, w);
  const sleeperN = await replaceSource("sleeper", s, w, f.sleeper, f.validIds, frozenIds);
  const espnN = await replaceSource("espn", s, w, f.espn, f.validIds, frozenIds);
  // A scrape that failed or came back empty (site down, markup changed, week not
  // published yet) keeps the previous rows rather than wiping that source.
  const cbsN = f.cbs.rows.length ? await replaceSource("cbs", s, w, f.cbs.rows, f.validIds, frozenIds) : 0;
  const fftN = f.fftoday.rows.length ? await replaceSource("fftoday", s, w, f.fftoday.rows, f.validIds, frozenIds) : 0;

  return {
    season: s,
    week: w,
    sleeper: sleeperN,
    espn: espnN,
    espnUnresolved: f.espnUnresolved,
    cbs: cbsN,
    cbsUnresolved: f.cbs.unresolved,
    fftoday: fftN,
    fftodayUnresolved: f.fftoday.unresolved,
  };
}

// ---- Freshness guard ----------------------------------------------------------
// Readers used to take whatever was in the table: a week with no rows (never
// refreshed, or the new week just started) silently became zeros. Now every
// reader calls ensureProjectionsFresh first: it refreshes when the week is
// empty or old, and throws ProjectionsUnavailableError when there is still
// nothing — so callers say "not loaded" instead of advising on zeros.

// A real week has several hundred rows per source; this only separates "loaded" from "empty".
export const MIN_PROJECTION_ROWS = 50;
// Projections move with injuries and news; re-pull after this long (best effort).
export const PROJECTION_STALE_MS = 12 * 60 * 60 * 1000;
// After a failed refresh, don't re-scrape on every tool call.
const RETRY_COOLDOWN_MS = 10 * 60 * 1000;

export class ProjectionsUnavailableError extends Error {
  constructor(
    public season: number,
    public week: number,
    detail?: string,
    advice = "Run the projections refresh (npx tsx scripts/phase2-check.ts) and try again; " +
      "until then any projected points would be meaningless zeros.",
  ) {
    super(`Week ${week} projections are not loaded${detail ? ` (${detail})` : ""}. ${advice}`);
  }
}

export type ProjectionStatus = "missing" | "stale" | "ok";

export function projectionStatus(rows: number, newest: Date | null, now = Date.now()): ProjectionStatus {
  if (rows < MIN_PROJECTION_ROWS || !newest) return "missing";
  return now - newest.getTime() > PROJECTION_STALE_MS ? "stale" : "ok";
}

export interface FreshnessDeps {
  stats: (season: number, week: number) => Promise<{ rows: number; newest: Date | null }>;
  refresh: (season: number, week: number) => Promise<unknown>;
  now?: () => number;
  // True when every game of the week has started (see allKickedOff).
  weekStarted?: (season: number, week: number, now: number) => Promise<boolean>;
}

const defaultDeps: FreshnessDeps = {
  stats: async (season, week) => {
    const [rows, newest] = await Promise.all([
      prisma.projection.count({ where: { season, week } }),
      prisma.projection.findFirst({ where: { season, week }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
    ]);
    return { rows, newest: newest?.updatedAt ?? null };
  },
  refresh: (season, week) => refreshProjections(season, week),
  weekStarted: async (season, week, now) =>
    allKickedOff(await prisma.gameLine.findMany({ where: { season, week }, select: { team: true, commenceTime: true } }), now),
};

const inFlight = new Map<string, Promise<void>>();
const lastFailure = new Map<string, number>();

// Make sure (season, week) has usable projections. Parallel callers share one
// refresh. A failed refresh is tolerated when older rows exist (stale data beats
// none) and fatal when the week is empty. Once every game has kicked off the rows
// are frozen, so there is nothing to scrape for.
export function ensureProjectionsFresh(season: number, week: number, deps: FreshnessDeps = defaultDeps): Promise<void> {
  const key = `${season}|${week}`;
  const hit = inFlight.get(key);
  if (hit) return hit;
  const now = deps.now ?? Date.now;
  const p = (async () => {
    const { rows, newest } = await deps.stats(season, week);
    const status = projectionStatus(rows, newest, now());
    if (status === "ok") return;
    const started = async () => (await deps.weekStarted?.(season, week, now())) ?? false;
    const tooLate = () =>
      new ProjectionsUnavailableError(
        season,
        week,
        "every game has already kicked off",
        "Pre-game projections can no longer be saved for this week; ask about the next week instead.",
      );
    if (await started()) {
      if (status === "missing") throw tooLate();
      return;
    }

    const failedAt = lastFailure.get(key);
    const coolingDown = failedAt != null && now() - failedAt < RETRY_COOLDOWN_MS;
    let failure: string | undefined;
    if (!coolingDown) {
      try {
        await deps.refresh(season, week);
        lastFailure.delete(key);
      } catch (e) {
        lastFailure.set(key, now());
        failure = (e as Error).message;
      }
    } else {
      failure = "a refresh just failed; not retrying yet";
    }

    const after = await deps.stats(season, week);
    if (projectionStatus(after.rows, after.newest, now()) === "missing") {
      // The refresh itself may have loaded the game times for the first time.
      if (await started()) throw tooLate();
      throw new ProjectionsUnavailableError(season, week, failure ?? "the refresh returned no rows");
    }
    // stale-but-present after a failed refresh: carry on with what we have.
  })().finally(() => inFlight.delete(key));
  inFlight.set(key, p);
  return p;
}
