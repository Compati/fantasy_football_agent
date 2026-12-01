// Live check: a refresh must not touch rows of teams whose game already kicked off.
import "dotenv/config";
import { prisma } from "@/lib/db";
import { getNflState } from "@/lib/sleeper";
import { refreshProjections } from "@/lib/ingest/projections";
import { refreshGameLines } from "@/lib/ingest/opponent";
import { kickedOffTeams } from "@/lib/ingest/freeze";

async function main() {
  const st = await getNflState();
  const season = Number(st.season), week = Number(process.env.PLAN_WEEK ?? st.week);
  const lines = () => prisma.gameLine.findMany({ where: { season, week }, orderBy: { team: "asc" } });
  const projs = () => prisma.projection.findMany({ where: { season, week }, orderBy: [{ source: "asc" }, { sleeperId: "asc" }] });
  const frozen = kickedOffTeams(await lines());
  const players = await prisma.player.findMany({ where: { nflTeam: { in: [...frozen] } }, select: { sleeperId: true } });
  const ids = new Set([...players.map((p) => p.sleeperId), ...frozen]);
  const key = (r: { sleeperId: string; source: string; points: number; updatedAt: Date }) => `${r.source}|${r.sleeperId}|${r.points}|${r.updatedAt.getTime()}`;
  const beforeP = (await projs()).filter((r) => ids.has(r.sleeperId)).map(key);
  const beforeL = (await lines()).filter((l) => frozen.has(l.team)).map((l) => `${l.team}|${l.spread}|${l.total}|${l.updatedAt.getTime()}`);
  console.log(`week ${week}: ${frozen.size} teams kicked off, ${beforeP.length} frozen projection rows, ${beforeL.length} frozen lines`);
  await refreshGameLines(season, week);
  await refreshProjections(season, week);
  const afterP = (await projs()).filter((r) => ids.has(r.sleeperId)).map(key);
  const afterL = (await lines()).filter((l) => frozen.has(l.team)).map((l) => `${l.team}|${l.spread}|${l.total}|${l.updatedAt.getTime()}`);
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  console.log("projections frozen intact:", same(beforeP, afterP), `(${afterP.length} rows after)`);
  console.log("game lines frozen intact:", same(beforeL, afterL), `(${afterL.length} after)`);
  console.log("total projection rows now:", (await projs()).length);
}
main().finally(() => prisma.$disconnect());
