// Playoff-window outlook for individual players: what a player is projected to
// give you in the weeks that decide the season, and when his bye is.
//
// Two facts shape this (checked against the 2026 schedule): NFL byes all fall in
// weeks 5-14 and fantasy playoffs start in week 15, so NO player has a bye inside
// the playoff window — byes only matter for the stretch run that decides whether
// you get there. So the outlook reports (a) projected points per playoff week
// and (b) the bye, flagged when it is still ahead of you.
//
// Future-week projections are Sleeper's (the only source with them); the current
// week keeps the 4-source consensus used everywhere else. Coarser than this
// week's number, so treat as a ranking signal for depth/drops, not precision.

import { getLeague, getSchedule } from "@/lib/sleeper";
import { byeWeekByTeam } from "@/lib/features/roster";
import { cachedProjections, seasonEndWeek } from "@/lib/features/trade-finder";

export interface PlayoffWindow {
  week: number; // current week
  playoffStart: number | null; // null = league has no playoffs (e.g. Guillotine)
  playoffWeeks: number[]; // fantasy playoff weeks still to be played (incl. current if inside)
  regularSeasonWeeksLeft: number; // regular-season weeks from `week` to the last one, inclusive
}

// Pure: derive the window from Sleeper's league settings.
export function playoffWindow(
  settings: Record<string, number> | undefined,
  week: number,
): PlayoffWindow {
  const start = settings?.playoff_week_start;
  const teams = settings?.playoff_teams;
  if (!start || !teams) return { week, playoffStart: null, playoffWeeks: [], regularSeasonWeeksLeft: 0 };
  const end = seasonEndWeek(start, teams);
  const playoffWeeks = Array.from({ length: Math.max(0, end - Math.max(start, week) + 1) }, (_, k) => Math.max(start, week) + k);
  return { week, playoffStart: start, playoffWeeks, regularSeasonWeeksLeft: Math.max(0, start - week) };
}

export interface PlayerWindowOutlook {
  // perWeek averages only the weeks with a published projection (projectedWeeks of
  // weeks.length); null when none are published — "unknown", NOT zero.
  playoff: { weeks: number[]; perWeek: number | null; total: number; projectedWeeks: number } | null;
  bye: { week: number; upcoming: boolean } | null; // upcoming = this week or later
}

// Pure: summarize one player. `projFor(week)` returns his projection that week
// (null = none published); `byeWeek` from the NFL schedule.
export function summarizeOutlook(
  projFor: (week: number) => number | null,
  byeWeek: number | null,
  w: PlayoffWindow,
): PlayerWindowOutlook {
  let playoff: PlayerWindowOutlook["playoff"] = null;
  if (w.playoffWeeks.length > 0) {
    // A week with no published projection is unknown, not zero: Sleeper simply has
    // no future-week number for some players (e.g. QB2s), and counting that as 0
    // would rank them below players who really are projected to score nothing.
    const known = w.playoffWeeks.map(projFor).filter((x): x is number => x != null);
    const total = known.reduce((s, x) => s + x, 0);
    playoff = {
      weeks: w.playoffWeeks,
      perWeek: known.length ? Math.round((total / known.length) * 10) / 10 : null,
      total: Math.round(total * 10) / 10,
      projectedWeeks: known.length,
    };
  }
  return { playoff, bye: byeWeek != null ? { week: byeWeek, upcoming: byeWeek >= w.week } : null };
}

// ---- DB/network wrapper -------------------------------------------------------

export interface WindowData {
  window: PlayoffWindow;
  outlookFor: (sleeperId: string, nflTeam: string | null, currentWeekProj: number) => PlayerWindowOutlook;
}

const SETTINGS_TTL_MS = 10 * 60 * 1000;
const settingsCache = new Map<string, { at: number; p: Promise<Record<string, number> | undefined> }>();
function leagueSettings(leagueExternalId: string): Promise<Record<string, number> | undefined> {
  const hit = settingsCache.get(leagueExternalId);
  if (hit && Date.now() - hit.at < SETTINGS_TTL_MS) return hit.p;
  const p = getLeague(leagueExternalId)
    .then((l) => l.settings)
    .catch(() => {
      settingsCache.delete(leagueExternalId);
      return undefined;
    });
  settingsCache.set(leagueExternalId, { at: Date.now(), p });
  return p;
}

// Everything needed to answer "what is this player worth in the playoff weeks".
// Sleeper leagues only; anything else gets a window with no playoffs.
export async function loadWindowData(
  league: { platform: string; externalId: string; season: number; ppr: number },
  week: number,
): Promise<WindowData> {
  const settings = league.platform === "sleeper" ? await leagueSettings(league.externalId) : undefined;
  const window = playoffWindow(settings, week);
  const [byes, ...byWeek] = await Promise.all([
    getSchedule(league.season).then(byeWeekByTeam).catch(() => new Map<string, number>()),
    ...window.playoffWeeks.filter((w) => w > week).map((w) => cachedProjections(league.season, w, league.ppr)),
  ]);
  const future = new Map(window.playoffWeeks.filter((w) => w > week).map((w, i) => [w, byWeek[i]] as const));
  return {
    window,
    outlookFor: (sleeperId, nflTeam, currentWeekProj) =>
      summarizeOutlook(
        (wk) => (wk === week ? currentWeekProj : (future.get(wk)?.get(sleeperId) ?? null)),
        nflTeam ? (byes.get(nflTeam) ?? null) : null,
        window,
      ),
  };
}
