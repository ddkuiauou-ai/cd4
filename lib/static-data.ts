import { monthlyDividendHistory } from './detail-metric-availability';
import type { DetailMetric } from './detail-presentation';
import { pairedMetric, type StaticDetailAssets, type YearlyHistory } from './static-detail-contract';

export type StaticDataRow = Record<string, unknown>;
type FileRequest = {
  tables: Promise<Map<string, StaticDataRow[]>>;
  selections: Map<string, Promise<StaticDataRow[]>>;
};
const inFlight = new Map<string, FileRequest>();
const completed = new Map<string, {request: FileRequest; rowCount: number}>();
const MAX_CACHED_TABLES = 64;
const MAX_CACHED_ROWS = 100_000;
let cachedRows = 0;

function rememberCompleted(url: string, request: FileRequest, rowCount: number) {
  // A large table remains usable by its current consumer without displacing
  // every smaller history or being retained beyond the cache's row budget.
  if (rowCount > MAX_CACHED_ROWS) return;
  completed.set(url, {request, rowCount});
  cachedRows += rowCount;
  while (completed.size > MAX_CACHED_TABLES || cachedRows > MAX_CACHED_ROWS) {
    const oldest = completed.entries().next().value;
    if (!oldest) break;
    completed.delete(oldest[0]);
    cachedRows -= oldest[1].rowCount;
  }
}

/** Decode without coercion: exact decimals, nulls and coverage objects are source data. */
export function decodeStaticTable(value: unknown): StaticDataRow[] {
  if (!value || typeof value !== 'object') throw new Error('정적 자료 형식이 올바르지 않습니다.');
  const table = value as { schemaVersion?: unknown; columns?: unknown; rows?: unknown };
  if (table.schemaVersion !== 1 || !Array.isArray(table.columns) || !Array.isArray(table.rows)
    || table.columns.some(column => typeof column !== 'string')
    || new Set(table.columns).size !== table.columns.length) throw new Error('정적 자료 형식이 올바르지 않습니다.');
  const columns = table.columns as string[];
  return table.rows.map(row => {
    if (!Array.isArray(row) || row.length !== columns.length) throw new Error('정적 자료의 열 개수가 일치하지 않습니다.');
    return Object.fromEntries(columns.map((column, index) => [column, row[index]]));
  });
}

function loadFile(url: string): FileRequest {
  const cached = completed.get(url);
  if (cached) {
    completed.delete(url); completed.set(url, cached);
    return cached.request;
  }
  const existing = inFlight.get(url);
  if (existing) return existing;
  const tables = fetch(url).then(async response => {
    if (!response.ok) throw new Error('이력 자료를 불러오지 못했습니다.');
    const file = await response.json();
    if (file?.schemaVersion === 1 && file.tables && typeof file.tables === 'object' && !Array.isArray(file.tables)) {
      return new Map(Object.entries(file.tables).map(([key, table]) => [key, decodeStaticTable(table)]));
    }
    return new Map([['', decodeStaticTable(file)]]);
  });
  const request: FileRequest = { tables, selections: new Map() };
  inFlight.set(url, request);
  // Pending requests are never evicted; failures never poison retries. Completed
  // tables use LRU limits so long browsing sessions release old decoded histories.
  void tables.then(decoded => {
    inFlight.delete(url);
    rememberCompleted(url, request, [...decoded.values()].reduce((count, rows) => count + rows.length, 0));
  }, () => { inFlight.delete(url); });
  return request;
}

/** One request per immutable URL, one decoded result per table. */
export function loadStaticRows(url: string, key = ''): Promise<StaticDataRow[]> {
  const file = loadFile(url);
  const existing = file.selections.get(key);
  if (existing) return existing;
  const result = file.tables.then(tables => {
    const rows = tables.get(key);
    if (!rows) {
      const cached = completed.get(url);
      if (cached?.request === file) {
        cachedRows -= cached.rowCount;
        completed.delete(url);
      }
      throw new Error('이력 자료에 필요한 표가 없습니다.');
    }
    return rows;
  });
  file.selections.set(key, result);
  return result;
}

/** Keep the primary metric's dates and preserve both publication states. */
export function combineStaticMetricRows(primary: StaticDataRow[], dependency: StaticDataRow[], field: keyof typeof pairedMetric) {
  const byDate = new Map(dependency.map(row => [row.date, row]));
  const stateField = `${field}State`;
  return primary.map(row => {
    const source = byDate.get(row.date);
    return { ...row, [field]: source?.[field] ?? null, ...(source && Object.hasOwn(source, stateField) ? { [stateField]: source[stateField] } : {}) };
  });
}

export type HistoryWindow = { start?: string; end?: string };

export async function loadYearlyHistory({ archive, current, currentTable, archiveDates, currentDates, currentStart }: YearlyHistory,
  { start, end }: HistoryWindow = {}) {
  if (start && end && start > end) return [];
  const intersects = (dates: [string, string]) => (!start || start <= dates[1]) && (!end || end >= dates[0]);
  const [priorYears, thisYear] = await Promise.all([
    archive && (archiveDates ? intersects(archiveDates) : !currentStart || !start || start < currentStart) ? loadStaticRows(archive) : [],
    current && (currentDates ? intersects(currentDates) : !currentStart || !end || end >= currentStart) ? loadStaticRows(current, currentTable) : [],
  ]);
  return [...priorYears, ...thisYear];
}

export function loadStaticHistory(url?: string, packs?: YearlyHistory, window?: HistoryWindow) {
  return packs ? loadYearlyHistory(packs, window) : url ? loadStaticRows(url) : Promise.resolve([]);
}

export async function loadStaticDetailData(assets: StaticDetailAssets, metric: DetailMetric, companyPage = false,
  includePrices = true, window?: HistoryWindow, { includeCompany = true, includeDependency = true } = {}): Promise<{
    sourceHistory: StaticDataRow[]; prices: StaticDataRow[]; companyHistory: StaticDataRow[];
    memberDividends?: Record<string, ReturnType<typeof monthlyDividendHistory>>;
  }> {
  if (assets.perHistory && metric === 'per' && !companyPage) {
    const [sourceHistory, prices] = await Promise.all([loadYearlyHistory(assets.perHistory.metric, window), includePrices ? loadYearlyHistory(assets.perHistory.prices, window) : []]);
    return { sourceHistory, prices, companyHistory: [] as StaticDataRow[] };
  }
  const sourceUrl = companyPage ? assets.companyHistory : metric === 'marketcap' ? assets.marketcap : assets.metrics?.[metric];
  const yearly = assets.yearly;
  const sourcePacks = companyPage ? yearly?.companyHistory : metric === 'marketcap' ? yearly?.marketcap : yearly?.metrics?.[metric];
  if (!sourceUrl && !sourcePacks) throw new Error('이 페이지의 이력 자료가 없습니다.');
  const pair = metric !== 'marketcap' ? pairedMetric[metric] : undefined;
  const dependency = includeDependency && !sourcePacks?.pair && pair
    && (assets.metrics?.[pair] || yearly?.metrics?.[pair]) ? pair : undefined;
  const members = includeCompany && (metric === 'div' || metric === 'dps') && assets.memberDividends;
  const [source, prices, companyHistory, dependencyRows, memberDividends] = await Promise.all([
    loadStaticHistory(sourceUrl, sourcePacks, window),
    includePrices ? loadStaticHistory(assets.prices, yearly?.prices, window) : [],
    includeCompany && metric === 'marketcap' ? loadStaticHistory(assets.companyHistory, yearly?.companyHistory, window) : [],
    dependency ? loadStaticHistory(assets.metrics?.[dependency], yearly?.metrics?.[dependency], window) : [],
    members ? Promise.all(Object.entries(members).map(async ([id, {pack, listingDate, delistingDate}]) => {
      const rows = await loadYearlyHistory(pack, window);
      const inPeriod = rows.filter(({date}) => typeof date === 'string' && (!listingDate || date >= listingDate)
        && (!delistingDate || date < delistingDate) && (!window?.start || date >= window.start)
        && (!window?.end || date <= window.end));
      return [id, monthlyDividendHistory(inPeriod, assets.historyCutoff, true)] as const;
    })).then(rows => Object.fromEntries(rows)) : undefined,
  ]);
  const sourceHistory = sourcePacks?.pair ? source.filter(row => row[metric + 'Present'] === true)
    : dependency ? combineStaticMetricRows(source, dependencyRows, dependency) : source;
  return { sourceHistory, prices, companyHistory, ...(memberDividends && { memberDividends }) };
}
