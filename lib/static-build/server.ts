import { adjustedDetailPrices } from '../adjusted-price';
import {filterListingRows,isolateListingValues,listingContains,nameForListingPeriod,selectListingPeriod} from '../security-lifecycle';
import { availableDetailMetrics, dividendReferenceDate, financialDetailMetrics, financialMetricProvided, monthlyDividendHistory, readDividendReference } from '../detail-metric-availability';
import { marketcapPriceReferenceWindow } from '../detail-comparison';
import fs from 'node:fs';
import path from 'node:path';
import { readPrivateHistory, type PrivateHistoryParts } from './private-history';
import { readPrivateJsonText } from './read-private-json';
import type { readSecurityByCode, readCompanySecurities } from '../data/security';
import type { readMetricsHistory } from '../data/history';
import type { CompanyMarketcapAggregated } from '../data/company';
import type { DetailMetric } from '../detail-presentation';
import { pairedMetric, type StaticDetailAssets, type YearlyHistory } from '../static-detail-contract';
import type { StaticRankingManifest } from './types';
import type { MarketCsvMetadata } from '../csv/market';
import { getScopedRankingParams } from '../ranking-page-address';
import { companyLogoKey } from '../company-logos';

export function isStaticBuild() {
  return process.env.NEXT_OUTPUT_MODE?.toLowerCase() === 'export' && process.env.STATIC_PREPARING !== '1';
}
export type StaticIdentity = {
  securityId: string; companyId: string | null; name: string; korName: string;
  ticker: string; exchange: string; type: string | null; delistingDate: string | null;
  routeCode: string | null; companyRouteCode: string | null;
};
type StaticCompanyIdentity = { companyId: string; name: string; korName: string | null; logo?: string | null };
export type StaticManifest = {
  historyPacks?: boolean;
  separatedCompanyAssets?: boolean;
  perPilot?: { securityId: string; history: NonNullable<StaticDetailAssets['perHistory']> };
  version: 1; snapshotId: string; generatedAt: string;
  marketCsv?: MarketCsvMetadata;
  sample: { enabled: boolean; selection?: string; securities: number; companies: number };
  routes: { path: string; kind: 'page' }[]; aliases: { path: string; target: string }[];
  securityCodes: string[]; companyCodes: string[];
  assets: { path: string; bytes: number; sha256: string }[]; requiredFiles: string[];
  securityAliases: Record<string, string>; companyAliases: Record<string, string>;
  companyRoutes: Record<string, string | null>;
  sourceRevisions: Record<string, string>;
  sourcePublications?: Record<string, { asOf: string | null; revision: string }>;
  referenceDate?: string | null;
};
type SecurityFile = {
  security: NonNullable<Awaited<ReturnType<typeof readSecurityByCode>>>;
  metrics: Awaited<ReturnType<typeof readMetricsHistory>>;
  historyParts?: PrivateHistoryParts;
  archive?: {prices:SecurityFile['security']['prices'];marketcaps:SecurityFile['security']['marketcaps'];metrics:SecurityFile['metrics']};
  assets: StaticDetailAssets;
  rankings: Record<string, { ranking: Record<string, unknown>; neighbors: Record<string, unknown>[] }>;
};
type CompanyFile = {
  company: CompanyMarketcapAggregated;
  companySecs: Awaited<ReturnType<typeof readCompanySecurities>>;
  assets: StaticDetailAssets; neighbors: Record<string, unknown>[];
};
const cache = new Map<string, { value: unknown; bytes: number }>();
const detailAssetCache = new Map<string, StaticDetailAssets>();
const neighborValueCache = new Map<string, Map<string, unknown>>();
type Period = ReturnType<typeof selectListingPeriod>;
const memberCache = new Map<string, { period: Period; state: 'published' | 'unpublished'; availableMetrics: ReturnType<typeof availableDetailMetrics> }>();
const dividendCache = new Map<string, ReturnType<typeof monthlyDividendHistory>>();
let cachedBytes = 0;
let manifestMemo: StaticManifest | undefined;
let securitiesById: Map<string, StaticIdentity> | undefined;
let companiesById: Map<string, StaticCompanyIdentity> | undefined;
let historyPackMemo: Record<string, YearlyHistory> | undefined;
let companyAssetsMemo: Record<string, StaticDetailAssets> | undefined;
let cachedGeneration: string | undefined;
export function staticInputDirectory() {
  // Only the export runner supplies this private snapshot. Tracing the dynamic
  // root would copy the entire project into the standalone server.
  return path.resolve(/* turbopackIgnore: true */ process.env.STATIC_SNAPSHOT_DIR || '.static-build');
}
function refreshStaticCache() {
  const directory = staticInputDirectory();
  // The release compiler is given a closed snapshot in a dedicated build directory.
  const snapshot = process.env.STATIC_RELEASE_FROZEN_SNAPSHOT;
  let generation: string;
  if (snapshot) {
    generation = directory + '\0' + snapshot;
  } else {
    const stat = fs.statSync(path.join(directory, 'manifest.json'), { bigint: true });
    generation = `${directory}:${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
  }
  if (generation !== cachedGeneration) {
    cache.clear(); cachedBytes = 0; manifestMemo = undefined; historyPackMemo = undefined; companyAssetsMemo = undefined; cachedGeneration = generation;
    securitiesById = undefined;
    companiesById = undefined;
    releaseSelection = undefined;
    detailAssetCache.clear(); memberCache.clear(); dividendCache.clear(); neighborValueCache.clear();
  }
}
export function readStaticJson<T>(relative: string): T {
  refreshStaticCache();
  const filename = path.join(staticInputDirectory(), relative);
  const cached = cache.get(filename);
  if (cached) { cache.delete(filename); cache.set(filename, cached); return cached.value as T; }
  const source = /^data\/(security|company)\//.test(relative)
    ? readPrivateJsonText(filename)
    : fs.readFileSync(filename, 'utf8');
  const value: unknown = JSON.parse(source);
  let bytes = Buffer.byteLength(source);
  if (relative.startsWith('data/security/')) {
    const file = value as SecurityFile;
    if (file.historyParts) {
      const { prices, marketcaps, metrics } = readPrivateHistory(staticInputDirectory(), file.historyParts);
      file.archive = { prices, marketcaps, metrics } as SecurityFile['archive'];
      bytes += prices.length * 250 + marketcaps.length * 200 + metrics.length * 250;
    }
  }
  if (bytes <= 16 * 1024 * 1024) {
    while (cachedBytes + bytes > 16 * 1024 * 1024 && cache.size) {
      const key = cache.keys().next().value!;
      cachedBytes -= cache.get(key)!.bytes; cache.delete(key);
    }
    cache.set(filename, { value, bytes }); cachedBytes += bytes;
  }
  return value as T;
}
export function getStaticManifest() {
  refreshStaticCache();
  if (manifestMemo) return manifestMemo;
  const manifest = readStaticJson<StaticManifest>('manifest.json');
  if (manifest.version !== 1) throw new Error('Unsupported static input version');
  manifestMemo = manifest;
  return manifest;
}
export function getStaticIdentities() { return readStaticJson<StaticIdentity[]>('identities.json'); }

export const STATIC_SEARCH_SECURITY_IDS_FILE = 'search-security-ids.json';

export function getStaticSearchIdentities() {
  const ids = readStaticJson<unknown>(STATIC_SEARCH_SECURITY_IDS_FILE);
  if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string')) {
    throw new Error('Invalid static search security IDs');
  }
  const searchable = new Set(ids);
  const rows = getStaticIdentities().filter(row => searchable.has(row.securityId));
  if (rows.length !== ids.length) throw new Error('Inconsistent static search security IDs');
  return rows;
}
export function resolveStaticSecurity(code: string) {
  let decoded: string; try { decoded = decodeURIComponent(code); } catch { return null; }
  const aliases = getStaticManifest().securityAliases;
  const id = Object.hasOwn(aliases, decoded) ? aliases[decoded] : undefined;
  if (!id) return null;
  securitiesById ??= new Map(getStaticIdentities().map(row => [row.securityId, row]));
  return securitiesById.get(id) ?? null;
}
export function resolveStaticCompany(code: string) {
  let decoded: string; try { decoded = decodeURIComponent(code); } catch { return null; }
  const aliases = getStaticManifest().companyAliases;
  const id = Object.hasOwn(aliases, decoded) ? aliases[decoded] : undefined;
  if (!id) return null;
  return staticCompaniesById().get(id) ?? null;
}
function staticCompaniesById() {
  return companiesById ??= new Map(readStaticJson<StaticCompanyIdentity[]>('companies.json').map(row => [row.companyId, row]));
}
export function getStaticCompanyLogoKeys(companyIds: readonly unknown[]) {
  const keys = new Map<string, string>();
  const ids = new Set(companyIds.filter((id): id is string => typeof id === 'string' && id.length > 0));
  if (!ids.size) return keys;
  refreshStaticCache();
  if (!companiesById && !fs.existsSync(path.join(staticInputDirectory(), 'companies.json'))) return keys;
  const companies = staticCompaniesById();
  for (const id of ids) {
    const key = companyLogoKey(id, companies.get(id)?.logo);
    if (key) keys.set(id, key);
  }
  return keys;
}
let releaseSelection: Set<string> | undefined;
function selectReleaseParams<Parameter>(all: Parameter[], address: (parameter: Parameter) => string) {
  const file = process.env.STATIC_RELEASE_PARAMS;
  if (!file) return all;
  releaseSelection ??= new Set<string>(JSON.parse(fs.readFileSync(file, 'utf8')));
  const selected = all.filter(parameter => releaseSelection!.has(address(parameter)));
  // The installed export requires a parameter for each compiled dynamic template.
  return selected.length ? selected : all.slice(0, 1);
}

export function getStaticRouteParams(kind: 'security' | 'company', segment = '') {
  const params = getStaticManifest()[kind === 'security' ? 'securityCodes' : 'companyCodes'].map(secCode => ({ secCode }));
  return selectReleaseParams(params, ({ secCode }) => `/${kind}/${encodeURIComponent(secCode)}/${segment ? segment + '/' : ''}`);
}
export function getStaticRankingManifest(metric: string, scope: 'security' | 'company'): StaticRankingManifest {
  return readStaticJson<StaticRankingManifest>(`rankings/${scope}-${metric}.json`);
}
export function getStaticRankingParams(metric: string, scope: 'security' | 'company') {
  const manifest = getStaticRankingManifest(metric, scope);
  const max = Math.max(1, ...Object.values(manifest.scopes).map(row => row.totalPages));
  const params = Array.from({ length: max }, (_, index) => ({ page: String(index + 1) }));
  if (scope === 'security') params.push(...getScopedRankingParams(manifest));
  return selectReleaseParams(params, ({ page }) => `/${scope === 'company' ? 'marketcaps' : metric}/${page}/`);
}
export function getStaticRankingPage<T>(metric: string, scope: 'security' | 'company', page: number, scopeKey = 'krx-all', expectedRevision?: string | null, descending = false): T {
  const scopes = getStaticRankingManifest(metric, scope).scopes;
  const entry = Object.hasOwn(scopes, scopeKey) ? scopes[scopeKey] : undefined;
  const changed = expectedRevision != null && (!entry?.publication || entry.publication.revision !== expectedRevision);
  const normalPage = Math.max(1, Math.floor(page) || 1);
  const skip = normalPage === 1 ? 0 : 20 + (normalPage - 2) * 100;
  if (!entry?.pages[String(normalPage)] || changed) return {
    state: entry?.state ?? 'unpublished', publication: entry?.publication ?? null,
    revisionChanged: changed, items: [], latestDate: entry?.publication?.asOf ?? null,
    totalCount: entry?.totalCount ?? 0, totalPages: entry?.totalPages ?? 1,
    page: normalPage, pageSize: normalPage === 1 ? 20 : 100, skip,
  } as T;
  const result = readStaticJson<T & { items: unknown[] }>(`assets/${entry.pages[String(normalPage)].replace(/^\//, '')}`);
  if (!descending) return result;
  // Stable sort retains the provider's ascending ID tie-break within a rank.
  // Descending queries are rare; normal exported pages read only one file.
  const items = Object.entries(entry.pages).sort(([a], [b]) => Number(a) - Number(b)).flatMap(([, url]) =>
    readStaticJson<{ items: Record<string, unknown>[] }>(`assets/${url.replace(/^\//, '')}`).items);
  items.sort((a, b) => Number(b.currentRank ?? b.marketcapRank) - Number(a.currentRank ?? a.marketcapRank));
  return { ...result, items: items.slice(skip, skip + (normalPage === 1 ? 20 : 100)) };
}
export function getStaticRankingCsv(scope: 'security' | 'company', metric: string) {
  const entry = getStaticRankingManifest(metric, scope).scopes['krx-all'];
  if (!entry?.csv) return { body: '순위 결과가 아직 공개되지 않았습니다.', status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' } };
  return { body: fs.readFileSync(path.join(staticInputDirectory(), 'assets', entry.csv.url), 'utf8'), status: 200,
    headers: readStaticJson<Record<string, string>>(`rankings/${scope}-${metric}-headers.json`) };
}
export function getStaticDetailAssets(kind: 'security' | 'company', id: string, metric?: DetailMetric): StaticDetailAssets | null {
  refreshStaticCache();
  const assets = kind === 'company' ? readStaticJson<CompanyFile>(`data/company/${id}.json`).assets
    : detailAssetCache.get(id) ?? securityDetailAssets(readStaticJson<SecurityFile>(`data/security/${id}.json`));
  if (!metric || !getStaticManifest().historyPacks) return assets;
  if (assets.yearly) return { historyCutoff: assets.historyCutoff, listingMetricAvailability: assets.listingMetricAvailability,
    memberDividends: metric === 'dps' || metric === 'div' ? assets.memberDividends : undefined,
    yearly: { prices: assets.yearly.prices, marketcap: metric === 'marketcap' ? assets.yearly.marketcap : undefined,
      companyHistory: metric === 'marketcap' ? assets.yearly.companyHistory : undefined, metrics: { [metric]: assets.yearly.metrics?.[metric] } } };

  historyPackMemo ??= readStaticJson<Record<string, YearlyHistory>>('history-packs.json');
  const packs = historyPackMemo;
  const paired = metric === 'marketcap' ? undefined : pairedMetric[metric];
  const primaryUrl = assets.metrics?.[metric];
  const pairedUrl = paired && assets.metrics?.[paired];
  const pair = primaryUrl && pairedUrl ? packs[[primaryUrl, pairedUrl].sort().join('|')] : undefined;
  const primary = pair ?? (primaryUrl ? packs[primaryUrl] : undefined);
  const dependency = !pair && pairedUrl ? packs[pairedUrl] : undefined;
  const marketcapUrl = metric === 'marketcap' ? assets.marketcap : undefined;
  const companyUrl = metric === 'marketcap' ? assets.companyHistory : undefined;
  const marketcap = marketcapUrl ? packs[marketcapUrl] : undefined;
  const companyHistory = companyUrl ? packs[companyUrl] : undefined;
  const prices = assets.prices ? packs[assets.prices] : undefined;
  return {
    prices: prices ? undefined : assets.prices,
    marketcap: marketcap ? undefined : marketcapUrl,
    companyHistory: companyHistory ? undefined : companyUrl,
    metrics: { [metric]: primary ? undefined : primaryUrl, ...(paired && !pair && !dependency ? { [paired]: pairedUrl } : {}) },
    historyCutoff: assets.historyCutoff,
    listingMetricAvailability: assets.listingMetricAvailability,
    yearly: { prices, marketcap, companyHistory, metrics: { [metric]: primary, ...(paired && dependency ? { [paired]: dependency } : {}) } },
  };
}
function securityDetailAssets(file: SecurityFile) {
  const cached = detailAssetCache.get(file.security.securityId);
  if (cached) return cached;
  const cutoff = securityHistoryCutoff(file);
  const periods = file.security.listingPeriods ?? [];
  const latest = selectListingPeriod(periods);
  const manifest = getStaticManifest();
  const pilot = manifest.perPilot;
  if (manifest.separatedCompanyAssets) companyAssetsMemo ??= readStaticJson<Record<string, StaticDetailAssets>>('company-assets.json');
  const company = file.security.companyId ? companyAssetsMemo?.[file.security.companyId] : undefined;
  const assets = { ...file.assets,
    yearly: file.assets.yearly ? { ...file.assets.yearly, companyHistory: company?.yearly?.companyHistory } : undefined,
    companyHistory: file.assets.companyHistory ?? company?.companyHistory,
    memberDividends: file.assets.memberDividends ?? company?.memberDividends,
    memberMarketcaps: file.assets.memberMarketcaps ?? company?.memberMarketcaps,
    memberPrices: file.assets.memberPrices ?? company?.memberPrices, ...(pilot?.securityId === file.security.securityId ? { perHistory: pilot.history } : {}), historyCutoff: cutoff,
    listingMetricAvailability: periods.length > 1 ? periods.map(period => ({ periodId: period.periodId,
      metrics: staticAvailability(file, period, period.periodId === latest?.periodId ? cutoff : undefined,
        period.periodId !== latest?.periodId) })) : undefined };
  detailAssetCache.set(file.security.securityId, assets);
  return assets;
}

function securityPublicationCutoff(file: SecurityFile) {
  return getStaticManifest().sourcePublications?.['security_latest/krx-all']?.asOf ?? file.security.publication?.asOf;
}

function securityHistoryCutoff(file: SecurityFile) {
  return file.assets.historyCutoff ?? securityPublicationCutoff(file);
}

function staticAvailability(file: SecurityFile, period: Period, cutoff?: string, historical = false) {
  const within = (row: { date: string }) => listingContains(period, row.date) && (!cutoff || row.date <= cutoff);
  const pending = new Set(financialDetailMetrics);
  for (const row of file.archive?.metrics ?? file.metrics) if (within(row)) {
    for (const metric of pending) if (financialMetricProvided(row, metric)) pending.delete(metric);
    if (!pending.size) break;
  }
  const observed = financialDetailMetrics.filter(metric => !pending.has(metric));
  const marketcap = (file.archive?.marketcaps ?? file.security.marketcaps).some(row => row.marketcap != null && within(row));
  return availableDetailMetrics(historical ? {} : file.security, marketcap ? ['marketcap', ...observed] : observed, period, cutoff);
}

function staticMemberDetails(file: SecurityFile) {
  const { security } = file;
  const cached = memberCache.get(security.securityId);
  if (cached) return cached;
  const period = selectListingPeriod(security.listingPeriods ?? []);
  const state = security.state === 'published' && listingContains(period, security.publication?.asOf) ? 'published' : 'unpublished';
  const details = { period, state, availableMetrics: staticAvailability(file, period, securityHistoryCutoff(file)) } as const;
  memberCache.set(security.securityId, details);
  return details;
}

function staticMemberRank(file: SecurityFile, metric: 'marketcap' | 'dps', period: Period) {
  const ranking = file.rankings?.[metric]?.ranking;
  const date = typeof ranking?.rankDate === 'string' ? ranking.rankDate : null;
  return ranking?.rankingState === 'included' && typeof ranking.currentRank === 'number'
    && listingContains(period, date)
    && (ranking.valueObservedAt == null || typeof ranking.valueObservedAt === 'string' && listingContains(period, ranking.valueObservedAt))
    ? { rank: ranking.currentRank, date } : undefined;
}

function staticCompanyMembers(file: CompanyFile | null, metric: string, current?: SecurityFile | null, referenceDay?: string | null) {
  const includeDividends = metric === 'dps' || metric === 'div';
  const includeDpsRank = metric === 'dps' && (file?.companySecs.length ?? 0) > 1;
  return file?.companySecs.map(member => {
    const id = member.securityId;
    let source = current?.security.securityId === id ? current : null;
    const getSource = () => source ??= readStaticJson<SecurityFile>(`data/security/${id}.json`);
    const { period, state, availableMetrics } = memberCache.get(id) ?? staticMemberDetails(getSource());
    const safe = isolateListingValues(member, period, false);
    let dividendHistory = includeDividends ? dividendCache.get(id) : undefined;
    if (includeDividends && !dividendHistory) {
      const observations = getSource();
      const inlineComparison = file.companySecs.length > 1 && !file.assets?.memberDividends;
      dividendHistory = monthlyDividendHistory(filterListingRows(observations.archive?.metrics ?? observations.metrics, period),
        securityPublicationCutoff(observations), inlineComparison);
      dividendCache.set(id, dividendHistory);
      if (dividendCache.size > 256) dividendCache.delete(dividendCache.keys().next().value!);
    }
    const referenceFile = referenceDay ? getSource() : null;
    const dividendReference = referenceDay && referenceFile
      ? readDividendReference(referenceDay, period, referenceFile.archive?.metrics ?? referenceFile.metrics,
        referenceFile.archive?.prices ?? referenceFile.security.prices) : undefined;
    const dpsRanking = includeDpsRank ? staticMemberRank(getSource(), 'dps', period) : undefined;
    return { ...safe, state, availableMetrics, ...(includeDividends ? { dividendHistory, dividendReference } : {}),
      ...(dpsRanking && { dpsRanking }) };
  }) ?? [];
}

function staticMarketcapMembers(members: ReturnType<typeof staticCompanyMembers>, current?: SecurityFile | null) {
  const window = marketcapPriceReferenceWindow(members);
  if (members.length < 2) return members;
  return members.map(member => {
    const file = current?.security.securityId === member.securityId ? current
      : readStaticJson<SecurityFile>(`data/security/${member.securityId}.json`);
    const { period } = staticMemberDetails(file);
    const marketcapRanking = staticMemberRank(file, 'marketcap', period);
    const marketcapReferencePrices = window?.securityIds.includes(member.securityId) ? (file.archive?.prices ?? file.security.prices)
      .filter(row => row.date >= window.start && row.date <= window.end && listingContains(period, row.date))
      .map(({ date, close }) => ({ date, close })) : undefined;
    return { ...member, ...(marketcapRanking && { marketcapRanking }), marketcapReferencePrices };
  });
}

function staticSelectedSecurity(file: SecurityFile, selectedPeriod: Period, historicalPeriod: boolean) {
  const cutoff = historicalPeriod ? undefined : securityHistoryCutoff(file);
  const within = (row: { date: string }) => listingContains(selectedPeriod, row.date) && (!cutoff || row.date <= cutoff);
  const security = isolateListingValues(file.security, selectedPeriod, historicalPeriod);
  const published = security.state === 'published' && listingContains(selectedPeriod, security.publication?.asOf);
  return { ...security, selectedPeriod, historicalPeriod, historyCutoff: cutoff,
    korName: historicalPeriod ? nameForListingPeriod(file.security.korName || file.security.name, file.security.lifecycleEvents ?? [], selectedPeriod) : file.security.korName,
    exchange: historicalPeriod ? selectedPeriod?.displayExchange ?? file.security.exchange : file.security.exchange,
    prices: (file.archive?.prices ?? file.security.prices.toReversed()).filter(within).reverse(),
    marketcaps: (file.archive?.marketcaps ?? file.security.marketcaps).filter(within),
    publication: published ? security.publication : null, state: published ? 'published' as const : 'unpublished' as const,
    availableMetrics: historicalPeriod ? staticAvailability(file, selectedPeriod, cutoff, true) : staticMemberDetails(file).availableMetrics };
}

/** Older frozen inputs store neighbor identities in detail files and values in ranking pages. */
function staticSecurityNeighbors(file: SecurityFile, metric: string) {
  const rows = file.rankings[metric]?.neighbors ?? [];
  if (!rows.some(row => !Object.hasOwn(row, 'value')) || !getStaticManifest().sourcePublications?.[`security_rank/krx-all/${metric}`]) return rows;
  let values = neighborValueCache.get(metric);
  if (!values) {
    const pages = getStaticRankingManifest(metric, 'security').scopes['krx-all']?.pages ?? {};
    values = new Map();
    for (const url of Object.values(pages)) {
      const page = readStaticJson<{ items: {securityId: string; currentRank: number; value: unknown}[] }>(`assets/${url.replace(/^\//, '')}`);
      for (const row of page.items) values.set(`${row.currentRank}/${row.securityId}`, row.value);
    }
    neighborValueCache.set(metric, values);
  }
  return rows.map(row => ({ ...row, value: row.value ?? values.get(`${row.currentRank}/${row.securityId}`) ?? null }));
}

export function getStaticSecurityDetail<T>(code: string, metric: string, start?: string, end?: string,periodId?:string): T | null {
  const identity = resolveStaticSecurity(code); if (!identity) return null;
  const file = readStaticJson<SecurityFile>(`data/security/${identity.securityId}.json`);
  const selectedPeriod=selectListingPeriod(file.security.listingPeriods ?? [],periodId);
  if (periodId && !selectedPeriod) return null;
  const latest=selectListingPeriod(file.security.listingPeriods ?? []);
  const historicalPeriod=Boolean(selectedPeriod&&latest&&selectedPeriod.periodId!==latest.periodId);
  const companyFile = !historicalPeriod && identity.companyId ? readStaticJson<CompanyFile>(`data/company/${identity.companyId}.json`) : null;
  const security = staticSelectedSecurity(file, selectedPeriod, historicalPeriod);
  securityDetailAssets(file);
  const candidateRanking=historicalPeriod?null:file.rankings[metric]?.ranking;
  const ranking=candidateRanking && listingContains(selectedPeriod,typeof candidateRanking.rankDate==='string'?candidateRanking.rankDate:null)
    && (candidateRanking.valueObservedAt==null || listingContains(selectedPeriod,typeof candidateRanking.valueObservedAt==='string'?candidateRanking.valueObservedAt:null)) ? candidateRanking:null;
  const rawPrices = security.prices.toReversed();
  const priceHistory = metric === 'price' ? rawPrices : adjustedDetailPrices(rawPrices, security.marketcaps);
  const source = metric === 'price' ? rawPrices : metric === 'marketcap' || metric === 'shares'
    ? security.marketcaps : file.archive?.metrics ?? file.metrics;
  const history = filterListingRows<{date:string}>(source,selectedPeriod).filter(row => (!start || row.date >= start) && (!end || row.date <= end) && (!security.historyCutoff || row.date <= security.historyCutoff));
  const includeDividends = metric === 'dps' || metric === 'div';
  const referenceDay = includeDividends && (companyFile?.companySecs.length ?? 0) > 1
    ? dividendReferenceDate(history, metric, security[`${metric}Date`]) : null;
  const members = staticCompanyMembers(companyFile, metric, file, referenceDay);
  return { security, company: companyFile?.company ?? null, companySecs: metric === 'marketcap' ? staticMarketcapMembers(members, file) : members,
    priceHistory, history,
    ranking, neighbors:ranking?.currentRank != null?staticSecurityNeighbors(file, metric):[] } as T;
}
export function getStaticCompanyDetail<T>(code: string, start?: string, end?: string): T | null {
  const identity = resolveStaticCompany(code); if (!identity) return null;
  const file = readStaticJson<CompanyFile>(`data/company/${identity.companyId}.json`);
  const representative = file.companySecs.find(row => row.type === '보통주');
  const representativeFile = representative ? readStaticJson<SecurityFile>(`data/security/${representative.securityId}.json`) : null;
  const security = representativeFile ? staticSelectedSecurity(representativeFile, selectListingPeriod(representativeFile.security.listingPeriods ?? []), false) : null;
  const company = file.company;
  const members = staticCompanyMembers(file, 'marketcap', representativeFile);
  return { company, companySecs: staticMarketcapMembers(members, representativeFile), security, priceHistory: security ? adjustedDetailPrices(security.prices.toReversed(), security.marketcaps) : [],
    history: company.registeredHistory.filter(row => (!start || row.date >= start) && (!end || row.date <= end)),
    ranking: { currentRank: company.marketcapRank, priorRank: company.marketcapPriorRank,
      rankingState: company.rankingState, exclusionReason: company.exclusionReason, publication: company.publication,
      state: company.state, value: company.totalMarketcap, rankDate: company.publication?.asOf ?? null }, neighbors: file.neighbors } as T;
}
