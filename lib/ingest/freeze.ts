// Pre-game snapshots must stay pre-game. Once a team's game has kicked off, its
// stored GameLine and Projection rows are frozen: a later refresh must neither
// overwrite them nor add new ones, or the backtest (and anyone reading the
// history) compares against post-kickoff numbers.

export interface KickoffRow {
  team: string;
  commenceTime: Date;
}

// Teams whose game has started (commenceTime at or before `now`).
export function kickedOffTeams(rows: KickoffRow[], now: number = Date.now()): Set<string> {
  const out = new Set<string>();
  for (const r of rows) if (r.commenceTime.getTime() <= now) out.add(r.team);
  return out;
}

// True once every game we know about this week has started, so a refresh has
// nothing left it is allowed to save. False when no game times are stored.
export function allKickedOff(rows: KickoffRow[], now: number = Date.now()): boolean {
  return rows.length > 0 && rows.every((r) => r.commenceTime.getTime() <= now);
}

// Split fresh rows into those safe to write and those that must be dropped
// because the keyed team already kicked off.
export function dropFrozen<T>(rows: T[], teamOf: (r: T) => string | null | undefined, frozen: Set<string>): T[] {
  return rows.filter((r) => {
    const t = teamOf(r);
    return !(t && frozen.has(t));
  });
}
