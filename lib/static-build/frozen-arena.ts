import { securityPath } from '../entity-paths';
import { arenaFinancialMetrics, arenaHistoricalWindow, historicalTopGroups, type ArenaHistory, type HistoricalCandidate } from '../dashboard-arena';
import type { RankingMetric } from '../ranking-view';

type Member = { securityId: string; name: string; korName: string | null; type: string | null };
type Common = { date: string; securityId: string | null; exchange: string; ticker: string; name: string | null; korName: string | null };
type Capital = Common & { marketcap: string | null };
type Financial = Common & Record<typeof arenaFinancialMetrics[number], string | null>;

/** Assemble the same anniversary leaders from the histories already being frozen. */
export function createFrozenArenaAccumulator(anchor: string, codes: ReadonlyMap<string, string | null>) {
  const [start, end] = arenaHistoricalWindow(anchor);
  const eligible = (row: Common) => row.date >= start && row.date <= end && ['KOSPI', 'KOSDAQ'].includes(row.exchange);
  const key = (row: Common) => JSON.stringify([row.exchange, row.ticker]);
  const name = (row: Common, member: Member) => row.korName || member.korName || row.name || member.name || row.ticker;
  const capital = new Map<string, { row: Capital; member: Member }>();
  const financial: { row: Financial; member: Member }[] = [];
  let capitalDay = '', financialDay = '';
  return {
    observe(member: Member, financialRows: readonly Financial[], marketcapRows: readonly Capital[]) {
      for (const row of marketcapRows) if (eligible(row)) {
        capital.set(row.date + key(row), { row, member });
        if (row.date > capitalDay) capitalDay = row.date;
      }
      for (const row of financialRows) if (eligible(row) && row.date >= financialDay) {
        if (row.date > financialDay) financial.length = 0;
        financialDay = row.date;
        financial.push({ row, member });
      }
    },
    result() {
      const leaders: ArenaHistory = {};
      function save(metric: RankingMetric, date: string, candidates: HistoricalCandidate[]) {
        const entries = historicalTopGroups(metric, candidates);
        if (!entries.length) return;
        leaders[metric] = { date, entries: entries.map(row => ({ ...row,
          href: securityPath({ securityId: row.id, routeCode: codes.get(row.id) ?? null }, metric) })) };
      }
      for (const metric of arenaFinancialMetrics) save(metric, financialDay, financial.map(({ row, member }) => ({
        id: member.securityId, name: name(row, member), ticker: row.ticker, type: member.type, value: row[metric],
        observedMarketcap: capital.get(row.date + key(row))?.row.marketcap ?? null,
      })));
      save('marketcap', capitalDay, [...capital.values()].filter(({ row }) => row.date === capitalDay).map(({ row, member }) => ({
        id: member.securityId, name: name(row, member), ticker: row.ticker, type: member.type,
        value: row.marketcap, observedMarketcap: row.marketcap,
      })));
      return { anchor, leaders };
    },
  };
}
