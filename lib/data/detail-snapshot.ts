import { adjustedDetailPrices } from '../adjusted-price';
import { isStaticBuild, getStaticSecurityDetail, getStaticCompanyDetail } from '../static-build/server';
import * as schema from "@/db/schema-postgres";
import { and, asc, desc, eq, gt, inArray, lt } from "drizzle-orm";
import { filterListingRows, isolateListingValues, listingContains, selectListingPeriod } from "../security-lifecycle";
import { marketcapPriceReferenceWindow } from '../detail-comparison';
import { availableDetailMetrics, dividendReferenceDate, financialDetailMetrics } from '../detail-metric-availability';
import { businessDate, toDataDTO } from "./dto";
import { readCompanyAggregatedMarketcap, getCompanyMarketcapRankingFilter, representativeSecurityOrder } from "./company";
import { readCompanySecurities, readSecurityByCode } from "./security";
import { historyRange, readDetailDividendHistory, readDetailDividendReferences, readDetailFinancialAvailability, readMetricsHistory, readPriceHistory, readCompanyRouteCodes } from "./history";
import { readSecurityMemberRanks, readSecurityMetricDetailRanking, readSecurityMetricNeighbors } from "./security-ranking-detail";
import { COMPANY_PUBLICATION_KEY, isCurrentResult, readPublication, readSnapshot, SECURITY_PUBLICATION_KEY, type ReadDatabase } from "./publication";

export type DetailMetric = schema.MetricType | "price" | "shares";
const inWindow = <Row extends { date: string }>(rows: Row[], start?: string, end?: string) =>
  rows.filter(row => (!start || row.date >= start) && (!end || row.date <= end));

async function readDetailAvailability(tx: ReadDatabase, security: Awaited<ReturnType<typeof readSecurityByCode>>,
  company: Awaited<ReturnType<typeof readCompanyAggregatedMarketcap>>, metric: DetailMetric) {
  const publication = await readPublication(tx, SECURITY_PUBLICATION_KEY);
  const cutoff = businessDate(publication?.asOf) ?? undefined;
  const members = company ? await readCompanySecurities(tx, company.companyId, company.securities.map(row => row.securityId)) : [];
  const periods = members.length ? await tx.query.securityListingPeriod.findMany({
    where: inArray(schema.securityListingPeriod.securityId, members.map(row => row.securityId)),
  }) : [];
  const selections = members.map(member => ({ securityId: member.securityId,
    period: selectListingPeriod(periods.filter(period => period.securityId === member.securityId)), cutoff }));
  const all = new Map(selections.map(selection => [selection.securityId, selection]));
  if (security) all.set(security.securityId, { securityId: security.securityId, period: security.selectedPeriod,
    cutoff: security.historicalPeriod ? undefined : cutoff });
  const [financial, dividends, ranks] = await Promise.all([
    readDetailFinancialAvailability(tx, [...all.values()]),
    metric === 'div' || metric === 'dps' ? readDetailDividendHistory(tx, selections) : undefined,
    metric === 'marketcap' || metric === 'dps' ? readSecurityMemberRanks(tx, selections.map(({ securityId }) => securityId), metric) : [],
  ]);
  const available = (row: NonNullable<typeof security> | typeof members[number]) => {
    const selection = all.get(row.securityId);
    const observed: Array<typeof financialDetailMetrics[number] | 'marketcap'> = [...(financial.get(row.securityId) ?? [])];
    if (row.marketcaps.some(entry => entry.marketcap != null && listingContains(selection?.period, entry.date)
      && (!selection?.cutoff || entry.date <= selection.cutoff))) observed.push('marketcap');
    return availableDetailMetrics(row, observed, selection?.period, selection?.cutoff);
  };
  const companySecs = members.map(member => {
    const period = all.get(member.securityId)?.period;
    const safe = isolateListingValues(member, period ?? null, false);
    const rank = ranks.find(row => row.securityId === member.securityId);
    const memberRanking = rank?.rank != null && listingContains(period, rank.date)
      && (!rank.valueObservedAt || listingContains(period, rank.valueObservedAt)) ? { rank: rank.rank, date: rank.date } : undefined;
    return { ...safe, availableMetrics: available(safe),
      state: isCurrentResult(safe, publication) && listingContains(period, cutoff) ? 'published' as const : 'unpublished' as const,
      ...(memberRanking && (metric === 'dps' ? { dpsRanking: memberRanking } : { marketcapRanking: memberRanking })),
      ...(dividends ? { dividendHistory: dividends.get(member.securityId) ?? [] } : {}) };
  });
  const reference = metric === 'marketcap' ? marketcapPriceReferenceWindow(companySecs) : null;
  const referencePrices = reference ? await readPriceHistory(tx, reference.securityIds, reference.start, reference.end) : [];
  return { companySecs: companySecs.map(member => ({ ...member,
    marketcapReferencePrices: reference?.securityIds.includes(member.securityId)
      ? referencePrices.filter(row => row.securityId === member.securityId).map(({ date, close }) => ({ date, close }))
      : undefined })),
    security: security ? { ...security, availableMetrics: available(security),
    historyCutoff: security.historicalPeriod ? undefined : cutoff } : null };
}

/** Official snapshots, source histories, membership and neighbors share one DB snapshot. */
function getLiveSecurityDetailSnapshot(code: string, metric: DetailMetric = "marketcap", start?: string, end?: string, periodId?: string) {
  historyRange(start, end);
  return readSnapshot(async tx => {
    const security = await readSecurityByCode(tx, code, periodId);
    if (!security) return null;
    const company = !security.historicalPeriod && security.companyId ? await readCompanyAggregatedMarketcap(tx, security.companyId, metric === 'marketcap') : null;
    const detail = await readDetailAvailability(tx, security, company, metric);
    const candidateRanking = security.historicalPeriod || metric === "price" || metric === "shares" ? null
      : await readSecurityMetricDetailRanking(tx, security.securityId, metric);
    const ranking=candidateRanking && listingContains(security.selectedPeriod,candidateRanking.rankDate) && (candidateRanking.valueObservedAt == null || listingContains(security.selectedPeriod,candidateRanking.valueObservedAt)) ? candidateRanking : null;
    const neighbors = ranking?.currentRank != null && metric !== "price" && metric !== "shares"
      ? await readSecurityMetricNeighbors(tx, ranking.currentRank, metric, ranking.rankDate, ranking.publication?.revision) : [];
    const rawPrices = security.prices.toReversed();
    const priceHistory = metric === 'price' ? rawPrices : adjustedDetailPrices(rawPrices, security.marketcaps);
    const cutoff = detail.security?.historyCutoff;
    const historyEnd = cutoff && (!end || end > cutoff) ? cutoff : end;
    const history = metric === "price" ? inWindow(rawPrices, start, end)
      : metric === "marketcap" || metric === "shares" ? inWindow(security.marketcaps, start, end)
      : start && historyEnd && start > historyEnd ? []
      : await readMetricsHistory(tx, security.securityId, start, historyEnd, security.selectedPeriod ?? undefined);
    const listingHistory = filterListingRows<{date:string}>(history,security.selectedPeriod);
    const referenceDay = detail.companySecs.length > 1 && (metric === 'dps' || metric === 'div')
      ? dividendReferenceDate(listingHistory, metric, security[`${metric}Date`]) : null;
    const references = referenceDay
      ? await readDetailDividendReferences(tx, detail.companySecs.map(member => member.securityId), referenceDay) : null;
    const companySecs = detail.companySecs.map(member => ({ ...member, dividendReference: references?.get(member.securityId) }));
    return { security: detail.security!, company, companySecs, ranking, neighbors, history: listingHistory, priceHistory };
  });
}

async function companyNeighbors(tx: ReadDatabase, rank: number | null) {
  if (rank == null) return [];
  const header = await readPublication(tx, COMPANY_PUBLICATION_KEY);
  if (!header) return [];
  const withRepresentative = { securities: { where: eq(schema.security.type, "보통주"),
    columns: { securityId: true }, orderBy: representativeSecurityOrder(), limit: 1 } } as const;
  const previous = await tx.query.company.findMany({ where: and(getCompanyMarketcapRankingFilter(header), lt(schema.company.marketcapRank, rank)),
    orderBy: [desc(schema.company.marketcapRank), asc(schema.company.companyId)], limit: 1, with: withRepresentative });
  const next = await tx.query.company.findMany({ where: and(getCompanyMarketcapRankingFilter(header), gt(schema.company.marketcapRank, rank)),
    orderBy: [asc(schema.company.marketcapRank), asc(schema.company.companyId)], limit: 1, with: withRepresentative });
  const routeCodes = await readCompanyRouteCodes(tx);
  return toDataDTO([...previous, ...next]).map(row => ({ ...row,
    routeCode: routeCodes.get(row.companyId) ?? null }));
}

function getLiveCompanyDetailSnapshot(code: string, start?: string, end?: string) {
  historyRange(start, end);
  return readSnapshot(async tx => {
    const decoded = (() => { try { return decodeURIComponent(code); } catch { return ""; } })();
    if (!decoded) return null;
    // A company stable ID has precedence; historical market.ticker links are aliases.
    const identity = await tx.query.company.findFirst({ where: eq(schema.company.companyId, decoded) });
    const aliasSecurity = identity ? null : await readSecurityByCode(tx, code);
    const companyId = identity?.companyId ?? aliasSecurity?.companyId;
    if (!companyId) return null;
    const company = await readCompanyAggregatedMarketcap(tx, companyId, true);
    if (!company) return null;
    const representative = company.securities.find(member => member.type === "보통주") ?? null;
    const security = representative ? await readSecurityByCode(tx, representative.securityId) : null;
    const detail = await readDetailAvailability(tx, security, company, 'marketcap');
    const priceHistory = security ? adjustedDetailPrices(security.prices.toReversed(), security.marketcaps) : [];
    const history = inWindow(company.registeredHistory, start, end);
    const ranking = { currentRank: company.marketcapRank, priorRank: company.marketcapPriorRank,
      rankingState: company.rankingState, exclusionReason: company.exclusionReason, publication: company.publication,
      state: company.state, value: company.totalMarketcap, rankDate: company.publication?.asOf ?? null };
    return { company, ...detail, history, priceHistory, ranking,
      neighbors: await companyNeighbors(tx, company.marketcapRank) };
  });
}

export function getSecurityDetailSnapshot(code: string, metric: DetailMetric = "marketcap", start?: string, end?: string, periodId?: string) {
  historyRange(start, end);
  if (isStaticBuild()) return Promise.resolve(getStaticSecurityDetail<Awaited<ReturnType<typeof getLiveSecurityDetailSnapshot>>>(code, metric, start, end, periodId));
  return getLiveSecurityDetailSnapshot(code, metric, start, end, periodId);
}
export function getCompanyDetailSnapshot(code: string, start?: string, end?: string) {
  historyRange(start, end);
  if (isStaticBuild()) return Promise.resolve(getStaticCompanyDetail<Awaited<ReturnType<typeof getLiveCompanyDetailSnapshot>>>(code, start, end));
  return getLiveCompanyDetailSnapshot(code, start, end);
}
