import { compareBusinessValues } from "./business-analysis";
import { compareVolumes, type RankingAmount, type RankingMetric, type RankingRow } from "./ranking-view";

export const arenaFinancialMetrics = ["per", "pbr", "eps", "bps", "dps", "div"] as const;
export const arenaMetrics = ["marketcap", ...arenaFinancialMetrics] as const;
export const arenaTodayWindowSize = 3;
export const arenaTodayRowLimit = 30;
export const arenaPastRankLimit = 4;
const arenaOverallRankLimit = 30;
const arenaClosingRankLimit = 30;
export const arenaDivisions = [
  { label: "이익", metric: "per", source: "eps" },
  { label: "자산", metric: "pbr", source: "bps" },
  { label: "배당", metric: "div", source: "dps" },
] as const;

export type ArenaQuote = Pick<RankingRow, "close" | "rate" | "priceDate" | "volume">;
export type ArenaEntry = { id: string; name: string; href: string | null; rank: number; value: RankingAmount; type: string | null; quote?: ArenaQuote; logoKey?: string | null };
type ArenaRanking = { date: string | null; rows: ArenaEntry[] };
export type ArenaRankings = Record<RankingMetric, ArenaRanking>;
type HistoricalEntry = ArenaEntry & { observedMarketcap?: string | null; ticker?: string };
export type ArenaHistory = Partial<Record<RankingMetric, { date: string; entries: HistoricalEntry[] }>>;
export type HistoricalCandidate = Omit<ArenaEntry, "rank" | "href" | "quote"> & { ticker: string; observedMarketcap: string | null };

/** Calendar bounds shared by the live query and frozen archive. */
export function arenaHistoricalWindow(anchor: string): [start: string, cutoff: string] {
  const [year, month, day] = anchor.split("-").map(Number);
  const previousYear = year - 1;
  const lastDay = new Date(Date.UTC(previousYear, month, 0)).getUTCDate();
  const cutoff = new Date(Date.UTC(previousYear, month - 1, Math.min(day, lastDay)));
  const start = new Date(cutoff);
  start.setUTCDate(start.getUTCDate() - 14);
  return [start.toISOString().slice(0, 10), cutoff.toISOString().slice(0, 10)];
}

export function historicalTopGroups(metric: RankingMetric, candidates: readonly HistoricalCandidate[]) {
  const direction = metric === "per" || metric === "pbr" ? 1 : -1;
  const ordered = candidates.filter(({ value }) => {
    const sign = compareBusinessValues(value, 0);
    return sign != null && (direction === -1 || sign > 0);
  }).sort((a, b) => direction * compareBusinessValues(a.value, b.value)! || a.id.localeCompare(b.id));
  const entries: (HistoricalCandidate & { rank: number })[] = [];
  const seen = new Set<string>();
  let rank = 1;
  for (const row of ordered) {
    if (seen.has(row.id)) continue;
    const previous = entries.at(-1);
    if (previous && compareBusinessValues(row.value, previous.value) !== 0) {
      rank = entries.length + 1;
      if (rank > arenaPastRankLimit) break;
    }
    entries.push({ ...row, rank });
    seen.add(row.id);
  }
  return entries;
}

export function historicalRepresentative(entries: readonly HistoricalEntry[]): ArenaEntry | null {
  return entries.toSorted((a, b) => compareVolumes(a.observedMarketcap ?? null, b.observedMarketcap ?? null)
    || (a.ticker ?? a.name).localeCompare(b.ticker ?? b.name, "ko-KR")
    || a.id.localeCompare(b.id))[0] ?? null;
}

export function arenaEntry(row: RankingRow): ArenaEntry | null {
  if (row.rank == null) return null;
  return { id: row.id, name: row.name, href: row.href, rank: row.rank, value: row.value, type: row.stockType,
    ...(row.logoKey ? { logoKey: row.logoKey } : {}),
    quote: { close: row.close, rate: row.rate, priceDate: row.priceDate, volume: row.volume } };
}

type Division = typeof arenaDivisions[number];
type ArenaScore = { entry: ArenaEntry; divisions: { label: Division["label"]; metric: Division["metric"]; source: Division["source"];
  value: RankingAmount; raw: RankingAmount; rank: number }[]; total: number; place: number };

/** Display analysis on the intersection of six matching public snapshots. */
export function scoreArena(rankings: ArenaRankings, date: string) {
  const metrics = arenaDivisions.flatMap(({ metric, source }) => [metric, source]);
  if (metrics.some(metric => rankings[metric].date !== date)) return { count: 0, scores: [], ready: false };
  const byMetric = Object.fromEntries(metrics.map(metric => [metric, new Map(rankings[metric].rows
    .filter(row => row.type === "보통주").map(row => [row.id, row]))])) as Record<typeof metrics[number], Map<string, ArenaEntry>>;
  const eligible = [...byMetric.per.values()].filter(row => metrics.every(metric => {
    const candidate = byMetric[metric].get(row.id);
    const sign = candidate ? compareBusinessValues(candidate.value, 0) : null;
    return sign != null && (metric === "div" || metric === "dps" ? sign >= 0 : sign > 0);
  }));
  const divisionRanks = arenaDivisions.map(({ metric }) => {
    const value = (entry: ArenaEntry) => byMetric[metric].get(entry.id)!.value;
    const direction = metric === "div" ? -1 : 1;
    const ordered = eligible.toSorted((a, b) => direction * compareBusinessValues(value(a), value(b))!);
    let rank = 0;
    return new Map(ordered.map((entry, index) => {
      if (index === 0 || compareBusinessValues(value(entry), value(ordered[index - 1])) !== 0) rank = index + 1;
      return [entry.id, rank];
    }));
  });
  const sorted = eligible.map(entry => {
    const divisions = arenaDivisions.map((division, index) => ({ ...division, rank: divisionRanks[index].get(entry.id)!,
      value: byMetric[division.metric].get(entry.id)!.value, raw: byMetric[division.source].get(entry.id)!.value }));
    return { entry, divisions, total: divisions.reduce((sum, division) => sum + division.rank, 0) };
  }).sort((a, b) => a.total - b.total || a.entry.id.localeCompare(b.entry.id));
  let place = 0;
  const scores: ArenaScore[] = sorted.map((row, index) => {
    if (index === 0 || row.total !== sorted[index - 1].total) place = index + 1;
    return { ...row, place };
  }).filter(row => row.place <= arenaOverallRankLimit);
  return { count: eligible.length, scores, ready: true };
}

type ClosingRow = Pick<ArenaEntry, "id" | "name" | "href" | "logoKey"> & ArenaQuote;

function closingRanks(ordered: ClosingRow[], compare: (a: ClosingRow, b: ClosingRow) => number) {
  const ranked: (ClosingRow & { place: number; tied: boolean })[] = [];
  let place = 0;
  for (const [index, row] of ordered.entries()) {
    const tiesPrevious = index > 0 && compare(row, ordered[index - 1]) === 0;
    if (!tiesPrevious) place += 1;
    if (place > arenaClosingRankLimit) break;
    const next = ordered[index + 1];
    ranked.push({ ...row, place, tied: tiesPrevious || (next !== undefined && compare(row, next) === 0) });
  }
  return ranked;
}

export function arenaClosing(entries: readonly ArenaEntry[], date: string) {
  const sample: ClosingRow[] = entries.flatMap(({ id, name, href, quote }) =>
    quote?.priceDate === date ? [{ id, name, href, ...quote }] : []);
  const compareRate = (a: ClosingRow, b: ClosingRow) => a.rate! - b.rate!;
  const compareVolume = (a: ClosingRow, b: ClosingRow) => compareVolumes(a.volume, b.volume);
  const gainers = sample.filter(row => row.rate != null && row.rate > 0).sort((a, b) => compareRate(b, a));
  const decliners = sample.filter(row => row.rate != null && row.rate < 0).sort(compareRate);
  const volume = sample.filter(row => row.volume != null).sort(compareVolume);
  const flat = sample.filter(row => row.rate === 0).length;
  return { sampleCount: entries.length, up: gainers.length, down: decliners.length,
    flat, unknown: entries.length - gainers.length - decliners.length - flat,
    groups: [{ label: "상승률", key: "up" as const, rows: closingRanks(gainers, compareRate) },
      { label: "하락률", key: "down" as const, rows: closingRanks(decliners, compareRate) },
      { label: "거래량", key: "volume" as const, rows: closingRanks(volume, compareVolume) }] };
}
