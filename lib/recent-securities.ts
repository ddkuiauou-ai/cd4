import { formatBusinessValue, formatCompactBusinessValue, formatMarketcapAmount, isBusinessDay, type BusinessValue } from "./business-analysis";
import { companyPath, companyRouteCodes, securityPath, securityRouteCodes, type SecurityRouteIdentity } from './entity-paths';
import { formatInvestorAmount } from './investor-number';
import { metricItems } from './metric-navigation';
/**
 * 최근 본 종목 관리 유틸리티
 * 로컬 스토리지를 사용하여 최근 본 종목을 저장하고 관리합니다.
 */

export interface RecentlyViewedSecurity {
    secCode: string; // "KOSPI.005930"
    securityId?: string;
    companyId?: string | null;
    logoKey?: string | null;
    routeCode?: string | null;
    lastPath?: string;
    lastCompanyMarketcap?: BusinessValue;
    name: string; // 영문명
    korName?: string; // 한글명
    ticker: string; // "005930"
    exchange: string; // "KOSPI"
    lastViewed: number; // 마지막 방문 타임스탬프
    lastMetric?: MetricType; // 기존 저장 항목과 호환되는 마지막 지표
    metrics: {
        per?: { value: number | string | null; lastViewed: number };
        marketcap?: { value: number | string | null; lastViewed: number };
        bps?: { value: number | string | null; lastViewed: number };
        eps?: { value: number | string | null; lastViewed: number };
        pbr?: { value: number | string | null; lastViewed: number };
        div?: { value: number | string | null; lastViewed: number };
        dps?: { value: number | string | null; lastViewed: number };
    };
}

const STORAGE_KEY = 'recently-viewed-securities';
const MAX_RECENT_SECURITIES = 50;
let snapshotText: string | null | undefined;
let snapshotRows: RecentlyViewedSecurity[] = [];

type RecentDetailContext = { period?: string; start?: string; end?: string };

/** Stored destinations are untrusted: accept detail routes and their known context only. */
function parseRecentDetailPath(value: unknown) {
    if (typeof value !== 'string' || /[\\#\u0000-\u0020]/.test(value)) return null;
    const [pathname, queryText = '', ...extra] = value.split('?');
    if (extra.length) return null;
    const match = pathname.match(/^\/(security|company)\/([^/?#]+)(?:\/(marketcap|per|pbr|eps|bps|div|dps))?\/?$/);
    if (!match) return null;
    let identity: string;
    try { identity = decodeURIComponent(match[2]); } catch { return null; }
    if (!identity || identity === '.' || identity === '..' || /[\\/?#\u0000-\u0020]/.test(identity)) return null;
    const source = new URLSearchParams(queryText);
    const query = new URLSearchParams();
    const period = source.get('period');
    if (match[1] === 'security' && source.getAll('period').length === 1 && period && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/.test(period)) query.set('period', period);
    const start = source.get('start'), end = source.get('end');
    const validRange = source.getAll('start').length <= 1 && source.getAll('end').length <= 1
        && (!start || isBusinessDay(start)) && (!end || isBusinessDay(end)) && !(start && end && start > end);
    if (validRange) {
        if (start) query.set('start', start);
        if (end) query.set('end', end);
    }
    return { kind: match[1], metric: match[3], pathname: `/${match[1]}/${encodeURIComponent(identity)}${match[3] ? `/${match[3]}` : ''}`, query };
}

function sanitizedRecentDetailPath(value: unknown): string | undefined {
    const parsed = parseRecentDetailPath(value);
    if (!parsed) return undefined;
    const query = parsed.query.toString();
    return `${parsed.pathname}${query ? `?${query}` : ''}`;
}

/** Build the recent destination from the resolved listing period and displayed range. */
export function recentDetailPath(path: string, context: RecentDetailContext): string {
    const query = new URLSearchParams();
    for (const key of ['period', 'start', 'end'] as const) {
        if (context[key]) query.set(key, context[key]);
    }
    return sanitizedRecentDetailPath(`${path}${query.size ? `?${query}` : ''}`) ?? '/marketcaps';
}

export function getRecentSecuritiesSnapshot(): RecentlyViewedSecurity[] {
    let stored: string | null = null;
    try { stored = localStorage.getItem(STORAGE_KEY); } catch { /* Storage may be disabled. */ }
    if (stored !== snapshotText) {
        snapshotText = stored;
        snapshotRows = getRecentlyViewedSecurities();
    }
    return snapshotRows;
}

export function subscribeRecentSecurities(listener: () => void): () => void {
    const onStorage = (event: StorageEvent) => {
        if (event.key === STORAGE_KEY || event.key === null) listener();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
}

// 메트릭 설정 (우선순위와 라벨)
export const METRIC_CONFIG = {
    marketcap: { priority: 1, label: '시총' },
    per: { priority: 2, label: 'PER' },
    div: { priority: 3, label: '배당' },
    dps: { priority: 4, label: '배당금' },
    bps: { priority: 5, label: 'BPS' },
    pbr: { priority: 6, label: 'PBR' },
    eps: { priority: 7, label: 'EPS' }
} as const;

// 메트릭 타입
export type MetricType = keyof typeof METRIC_CONFIG;

// 메트릭 값 포맷 함수
export function formatMetricValue(type: string, value: number | string | null): string {
    const ratio = type === 'per' || type === 'pbr' || type === 'div';
    const formatted = ratio ? formatBusinessValue(value) : formatCompactBusinessValue(value);
    return formatted === '—' ? formatted : `${formatted}${type === 'per' || type === 'pbr' ? '배' : type === 'div' ? '%' : '원'}`;
}

// 메트릭 라벨을 URL 파라미터로 변환
export function getMetricUrlParam(label: string): string {
    const typeMap: Record<string, string> = {
        '시총': 'marketcap',
        'PER': 'per',
        '배당': 'div',
        '배당금': 'dps',
        'BPS': 'bps',
        'PBR': 'pbr',
        'EPS': 'eps'
    };
    return typeMap[label] || 'per';
}

/** A ticker has one identity across listing periods, markets and legacy SID changes. */
export function getRecentSecurityKey(security: Pick<RecentlyViewedSecurity, 'ticker' | 'secCode'>): string {
    return security.ticker ? `ticker:${security.ticker}` : `code:${security.secCode}`;
}

function normalizeRecentSecurities(securities: RecentlyViewedSecurity[]): RecentlyViewedSecurity[] {
    const result = new Map<string, RecentlyViewedSecurity>();
    for (const item of [...securities].sort((a, b) => b.lastViewed - a.lastViewed)) {
        const key = getRecentSecurityKey(item);
        const newest = result.get(key);
        if (!newest) {
            result.set(key, { ...item, metrics: { ...item.metrics } });
            continue;
        }
        // Keep the newest visit's name, destination and period; merge each metric by its own timestamp.
        for (const metric of Object.keys(METRIC_CONFIG) as MetricType[]) {
            const candidate = item.metrics[metric];
            const current = newest.metrics[metric];
            if (candidate && (!current || candidate.lastViewed > current.lastViewed)) newest.metrics[metric] = candidate;
        }
    }
    return [...result.values()].slice(0, MAX_RECENT_SECURITIES);
}

/**
 * 로컬 스토리지에서 최근 본 종목 목록을 가져옵니다.
 */
export function getRecentlyViewedSecurities(): RecentlyViewedSecurity[] {
    if (typeof window === 'undefined') return [];

    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (!stored) return [];

        const parsed: unknown = JSON.parse(stored);
        if (!Array.isArray(parsed)) return [];
        return normalizeRecentSecurities(parsed.filter((item): item is RecentlyViewedSecurity =>
            item && typeof item.secCode === 'string' && typeof item.ticker === 'string' &&
            typeof item.name === 'string' && typeof item.exchange === 'string' &&
            Number.isFinite(item.lastViewed) && item.metrics && typeof item.metrics === 'object'
        ).map(item => ({ ...item, lastPath: sanitizedRecentDetailPath(item.lastPath) })));
    } catch (error) {
        console.error('Failed to load recently viewed securities:', error);
        return [];
    }
}

/** Persist local repairs after mounting, keeping external-store snapshot reads side-effect free. */
export function repairRecentlyViewedSecurities(): void {
    if (typeof window === 'undefined') return;
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (!stored || !Array.isArray(JSON.parse(stored))) return;
        const repaired = JSON.stringify(getRecentlyViewedSecurities());
        if (stored !== repaired) {
            localStorage.setItem(STORAGE_KEY, repaired);
            notifyRecentSecuritiesChanged();
        }
    } catch { /* Normalized records remain readable when storage cannot be written. */ }
}

/**
 * 로컬 스토리지에 최근 본 종목을 추가합니다.
 * 이미 존재하는 종목이면 해당 지표 정보를 업데이트합니다.
 */
export function addRecentlyViewedSecurity(
    security: Omit<RecentlyViewedSecurity, 'lastViewed' | 'metrics'>,
    metricType: MetricType,
    metricValue?: number | string | null
): void {
    if (typeof window === 'undefined') return;

    try {
        const securities = getRecentlyViewedSecurities();
        const now = Date.now();
        const secCode = security.secCode;

        const updated = normalizeRecentSecurities([{
            ...security,
            lastMetric: metricType,
            lastPath: sanitizedRecentDetailPath(security.lastPath) || securityPath({ securityId: security.securityId || secCode, routeCode: security.routeCode ?? secCode }, metricType),
            lastViewed: now,
            metrics: { [metricType]: { value: metricValue ?? null, lastViewed: now } },
        }, ...securities]);

        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
        notifyRecentSecuritiesChanged();
    } catch (error) {
        console.error('Failed to save recently viewed security:', error);
    }
}

/**
 * 특정 종목을 최근 본 종목 목록에서 제거합니다.
 */
export function removeRecentlyViewedSecurity(secCode: string): void {
    if (typeof window === 'undefined') return;

    try {
        const securities = getRecentlyViewedSecurities();
        const filteredSecurities = securities.filter(s => s.secCode !== secCode);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(filteredSecurities));
        notifyRecentSecuritiesChanged();
    } catch (error) {
        console.error('Failed to remove recently viewed security:', error);
    }
}

/**
 * 최근 본 종목 목록을 모두 삭제합니다.
 */
export function clearRecentlyViewedSecurities(): void {
    if (typeof window === 'undefined') return;

    try {
        localStorage.removeItem(STORAGE_KEY);
        notifyRecentSecuritiesChanged();
    } catch (error) {
        console.error('Failed to clear recently viewed securities:', error);
    }
}

/**
 * 특정 종목이 최근 본 종목 목록에 있는지 확인합니다.
 */
export function isSecurityRecentlyViewed(secCode: string): boolean {
    const securities = getRecentlyViewedSecurities();
    return securities.some(s => s.secCode === secCode);
}

/** Same-tab updates use the same event as cross-tab changes. */
function notifyRecentSecuritiesChanged() {
    window.dispatchEvent(new StorageEvent('storage', {
        key: STORAGE_KEY, newValue: localStorage.getItem(STORAGE_KEY),
    }));
}

export function getLastViewedMetric(security: RecentlyViewedSecurity): MetricType {
    if (security.lastMetric && security.lastMetric in METRIC_CONFIG) return security.lastMetric;
    return (Object.entries(security.metrics)
        .filter(([type, data]) => type in METRIC_CONFIG && data)
        .sort((a, b) => (b[1]?.lastViewed ?? 0) - (a[1]?.lastViewed ?? 0))[0]?.[0] ?? 'marketcap') as MetricType;
}

export function getRecentSecurityPath(security: RecentlyViewedSecurity): string {
    const destination = parseRecentDetailPath(security.lastPath);
    if (destination) {
        const query = destination.query.size ? '?' + destination.query : '';
        return destination.kind === 'security' && !destination.metric
            ? destination.pathname + '/marketcap' + query + '#price-history' : destination.pathname + query;
    }
    return securityPath({ securityId: security.securityId || security.secCode, routeCode: security.secCode }, getLastViewedMetric(security));
}

export function getRecentSecurityPreview(security: RecentlyViewedSecurity, path: string): { label: string; valueText?: string } {
    const priceHistory = path.endsWith('#price-history');
    const destination = parseRecentDetailPath(priceHistory ? path.slice(0, -'#price-history'.length) : path);
    if (!destination) return { label: '종목 상세' };
    if (priceHistory && destination.kind === 'security' && destination.metric === 'marketcap') return { label: '주가·거래' };
    if (!destination.metric) return { label: destination.kind === 'company' ? '기업 개요' : '주가·거래' };
    const item = metricItems.find(item => item.key === destination.metric);
    if (!item) return { label: '종목 상세' };
    if (destination.kind === 'company' && item.key === 'marketcap') {
        const amount = formatMarketcapAmount(security.lastCompanyMarketcap ?? null);
        return amount === '—' ? { label: '합산 시가총액' } : { label: '합산 시가총액', valueText: `합산 시총 ${amount}` };
    }
    const observation = security.metrics[item.key];
    if (observation?.lastViewed !== security.lastViewed) return { label: item.label };
    const unit = item.key === 'per' || item.key === 'pbr' ? '배' : item.key === 'div' ? '%' : '원';
    const amount = item.key === 'marketcap' ? formatMarketcapAmount(observation.value) : formatInvestorAmount(observation.value, unit);
    const shortLabel = item.key === 'div' ? '배당률' : METRIC_CONFIG[item.key].label;
    return amount === '—' ? { label: item.label } : { label: item.label, valueText: `${shortLabel} ${amount}` };
}

/** Upgrade old aliases only after a unique match in the complete identity inventory. */
export function migrateRecentSecurityIdentities(identities: readonly (SecurityRouteIdentity & { companyId?: string | null; type?: string | null; delistingDate?: Date | string | null })[]): void {
    if (typeof window === 'undefined') return;
    const recent = getRecentlyViewedSecurities();
    const aliases = securityRouteCodes(identities);
    const companies = companyRouteCodes(identities.map(identity => ({ ...identity, companyId: identity.companyId ?? null })));
    const result = new Map<string, RecentlyViewedSecurity>();
    for (const item of recent) {
        const byId = identities.find(identity => identity.securityId === (item.securityId || item.secCode));
        const matches = byId ? [byId] : identities.filter(identity => item.ticker
            ? identity.ticker === item.ticker : `${identity.exchange}.${identity.ticker}` === item.secCode);
        const identity = matches.length === 1 ? matches[0] : null;
        const routeCode = identity ? aliases.get(identity.securityId) ?? null : item.routeCode;
        const destination = parseRecentDetailPath(item.lastPath);
        const path = !identity ? item.lastPath : destination?.kind === 'security'
            ? securityPath({ ...identity, routeCode }, destination.metric)
            : destination?.kind === 'company' && identity.companyId
                ? companyPath({ companyId: identity.companyId, routeCode: companies.get(identity.companyId) ?? null }, destination.metric)
                : securityPath({ ...identity, routeCode }, getLastViewedMetric(item));
        const query = destination?.query.toString();
        const updated: RecentlyViewedSecurity = identity ? { ...item, securityId: identity.securityId, routeCode,
            secCode: routeCode || identity.securityId,
            lastPath: path && query ? `${path}?${query}` : path } : item;
        const key = updated.securityId || updated.secCode;
        const previous = result.get(key);
        if (!previous) result.set(key, updated);
        else {
            const merged = { ...updated.metrics, ...previous.metrics };
            for (const metric of Object.keys(updated.metrics) as MetricType[]) {
                if ((updated.metrics[metric]?.lastViewed ?? 0) > (merged[metric]?.lastViewed ?? 0)) merged[metric] = updated.metrics[metric];
            }
            result.set(key, { ...previous, metrics: merged });
        }
    }
    const migrated = [...result.values()].sort((a, b) => b.lastViewed - a.lastViewed).slice(0, MAX_RECENT_SECURITIES);
    if (JSON.stringify(migrated) !== JSON.stringify(recent)) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated)); notifyRecentSecuritiesChanged(); } catch { /* Keep the readable records when storage is unavailable. */ }
    }
}
