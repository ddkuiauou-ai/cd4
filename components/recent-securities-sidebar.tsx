"use client";

import { SiteDocumentLink as Link } from "@/components/site-document-link";
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import { ChevronDown, X } from "lucide-react";
import { companyLogoKey } from "@/lib/company-logos";
import {
    removeRecentlyViewedSecurity, clearRecentlyViewedSecurities, METRIC_CONFIG,
    formatMetricValue, getLastViewedMetric,
    getRecentSecurityKey, getRecentSecurityPath, getRecentSecurityPreview, migrateRecentSecurityIdentities, repairRecentlyViewedSecurities,
    getRecentSecuritiesSnapshot, subscribeRecentSecurities,
} from "@/lib/recent-securities";
import { useSearchData } from './search-data';
import CompanyLogo from './CompanyLogo';
import { RecentPanelTrigger, useRecentPanelOpenedFromPreview } from './recent-panel-trigger';
import styles from './recent-securities-sidebar.module.css';

const previewLimits = {
    preview: { collapsed: 5, expanded: 10 },
    ranking: { collapsed: 10, expanded: 15 },
};

export function RecentSecuritiesSidebar({ currentSecCode, variant = 'full' }: { currentSecCode?: string; variant?: 'full' | keyof typeof previewLimits }) {
    const snapshot = useSyncExternalStore(subscribeRecentSecurities, getRecentSecuritiesSnapshot, () => null);
    const securities = snapshot ?? [];
    const mounted = snapshot !== null;
    const pathname = usePathname();
    const headingId = useId();
    const moreRecordsId = useId();
    const [hovered, setHovered] = useState(false);
    const [keptExpanded, setKeptExpanded] = useState(false);
    const panelOpenedFromPreview = useRecentPanelOpenedFromPreview();
    const { data: searchData, status: searchStatus } = useSearchData();
    const searchById = useMemo(() => new Map(searchData.map(item => [item.securityId, item])), [searchData]);
    useEffect(() => { repairRecentlyViewedSecurities(); }, []);
    useEffect(() => {
        if (searchStatus === 'success') migrateRecentSecurityIdentities(searchData);
    }, [pathname, searchData, searchStatus]);
    const limits = variant === 'full' ? null : previewLimits[variant];
    const compact = limits !== null;
    const expanded = hovered || keptExpanded || panelOpenedFromPreview;
    const showTrigger = limits !== null && securities.length > (expanded ? limits.expanded : limits.collapsed);

    function expandPreview() {
        flushSync(() => setKeptExpanded(true));
        document.getElementById(moreRecordsId)?.querySelector('a')?.focus();
    }

    const renderList = (records: typeof securities, label?: string) => (
        <ul aria-label={label} className={compact ? styles.previewList : "divide-y divide-border rounded-sm border border-border bg-background"}>
            {records.map(security => {
                const href = getRecentSecurityPath(security);
                const name = security.korName || security.name;
                const current = searchById.get(security.securityId || security.secCode);
                const owner = security.companyId === undefined ? current?.companyId : security.companyId;
                const logoKey = companyLogoKey(owner, current?.logoKey) ?? companyLogoKey(owner, security.logoKey);
                const recentView = compact ? getRecentSecurityPreview(security, href) : undefined;
                const metric = compact ? null : getLastViewedMetric(security);
                const value = metric ? security.metrics[metric]?.value ?? null : null;
                return <li key={getRecentSecurityKey(security)} className="flex items-center">
                    <Link href={href} prefetch={false}
                        aria-current={currentSecCode && (security.secCode === currentSecCode || security.securityId === currentSecCode) ? 'page' : undefined}
                        aria-label={recentView?.valueText ? `${name} ${recentView.valueText}` : undefined}
                        className={`${styles.recentLink} ${compact ? '' : styles.fullLink} min-w-0 flex-1 px-3 py-3 hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`}>
                        <CompanyLogo logoKey={logoKey} size={24} className={styles.recentLogo} />
                        <span className="block break-keep text-sm font-medium [overflow-wrap:anywhere]">{name}</span>
                        {recentView ? <span className={styles.previewDetail} title={recentView.valueText ? recentView.label : undefined}>
                            {recentView.valueText ?? recentView.label}
                        </span>
                            : <span className="mt-1 flex flex-wrap justify-between gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                            <span>{security.ticker} · {security.exchange}</span>
                            {metric && <span>{METRIC_CONFIG[metric].label} {formatMetricValue(metric, value)}</span>}
                        </span>}
                    </Link>
                    <button type="button" onClick={event => {
                        const row = event.currentTarget.closest('li');
                        const nextFocus = compact && (row?.nextElementSibling?.querySelector('button')
                            ?? row?.previousElementSibling?.querySelector('button')
                            ?? document.getElementById(headingId));
                        removeRecentlyViewedSecurity(security.secCode);
                        if (nextFocus) nextFocus.focus({ preventScroll: true });
                    }} aria-label={`${name} 최근 기록 삭제`}
                        className={compact ? styles.previewDelete : 'mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground'}>
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                </li>;
            })}
        </ul>
    );

    function renderRecords() {
        if (!mounted) return <p className="py-4 text-sm text-muted-foreground" role="status">최근 본 종목을 불러오는 중…</p>;
        if (!securities.length) return <p className="py-4 text-sm text-muted-foreground">종목을 둘러보면 이곳에 표시됩니다.</p>;
        if (!limits) return renderList(securities);

        const extraRecords = securities.slice(limits.collapsed, limits.expanded);
        return <div className={styles.previewRows}>
            {renderList(securities.slice(0, limits.collapsed))}
            {extraRecords.length > 0 && <div id={moreRecordsId} className={styles.extraRecords} inert={!expanded}>
                <div className={styles.extraRecordsClip}>
                    {renderList(extraRecords, '추가 최근 본 종목')}
                </div>
            </div>}
        </div>;
    }

    return (
        <section className={compact ? 'recent-securities' : 'recent-securities space-y-3'} aria-labelledby={headingId}
            data-recent-preview={compact || undefined} data-recent-expanded={compact ? expanded : undefined}
            onPointerEnter={compact ? event => { if (event.pointerType === 'mouse') setHovered(true); } : undefined}
            onPointerLeave={compact ? event => { if (event.pointerType === 'mouse') setHovered(false); } : undefined}
            onFocus={compact ? event => {
                if (event.target.matches(':focus-visible') && event.target.getAttribute('aria-controls') !== moreRecordsId) setKeptExpanded(true);
            } : undefined}
            onBlur={compact ? event => {
                if (!event.currentTarget.contains(event.relatedTarget)) setKeptExpanded(false);
            } : undefined}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                    <h2 id={headingId} tabIndex={compact ? -1 : undefined} className="text-base font-semibold">최근 본 종목</h2>
                    {mounted && <span className={styles.count}>{securities.length}개</span>}
                </div>
                {!compact && securities.length > 0 && <button type="button" onClick={() => clearRecentlyViewedSecurities()}
                    className="min-h-9 text-xs text-muted-foreground hover:text-foreground">전체 삭제</button>}
            </div>
            {renderRecords()}
            {showTrigger && (expanded
                ? <RecentPanelTrigger className={`${styles.recordsButton} ${styles.allRecords}`}>
                    전체 기록 보기
                    <ChevronDown size={16} aria-hidden="true" />
                </RecentPanelTrigger>
                : <button type="button" className={styles.recordsButton} data-recent-panel-trigger
                    aria-label="최근 본 종목 더 보기" aria-controls={moreRecordsId} aria-expanded={false} onClick={expandPreview}>
                    <ChevronDown size={16} aria-hidden="true" />
                </button>)}
        </section>
    );
}
