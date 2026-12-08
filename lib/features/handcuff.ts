// RB handcuffs from Sleeper's depth chart: for each lead back you roster, who is
// next in line and can you get him. Depth order is not workload — a "backup" in
// a committee already plays; the numbers alongside say how much.

import { isUnavailable } from "@/lib/features/injury";

export interface DepthRb {
  sleeperId: string;
  name: string;
  nflTeam: string | null;
  depthOrder: number | null; // 1 = lead back
  injuryStatus: string | null;
}

export interface HandcuffPair {
  starter: DepthRb;
  backup: DepthRb | null; // null = no healthy back listed behind him
}

// Only backs listed first on their team get a handcuff. The backup is the next
// healthy back down the chart.
export function findHandcuffs(myRbs: DepthRb[], leagueRbs: DepthRb[]): HandcuffPair[] {
  return myRbs
    .filter((s) => s.depthOrder === 1 && s.nflTeam)
    .map((starter) => {
      const behind = leagueRbs
        .filter((p) => p.nflTeam === starter.nflTeam && p.sleeperId !== starter.sleeperId)
        .filter((p) => p.depthOrder != null && p.depthOrder > 1 && !isUnavailable(p.injuryStatus))
        .sort((a, b) => a.depthOrder! - b.depthOrder!);
      return { starter, backup: behind[0] ?? null };
    });
}
