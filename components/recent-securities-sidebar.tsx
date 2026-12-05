"use client";

import { SiteDocumentLink as Link } from "@/components/site-document-link";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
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
import { RecentPanelTrigger, useRecentPanelOpen } from './recent-panel-trigger';
import styles from './recent-securities-sidebar.module.css';

export function RecentSecuritiesSidebar({ currentSecCode, variant = 'full' }: { currentSecCode?: string; variant?: 'full' | 'preview' | 'rail' }) {
    const snapshot = useSyncExternalStore(subscribeRecentSecurities, getRecentSecuritiesSnapshot, () => null);
    const securities = snapshot ?? [];
    const mounted = snapshot !== null;
    const pathname = usePathname();
    const headingId = useId();
    const moreRecordsId = useId();
    const compactListsRef = useRef<HTMLDivElement>(null);
    const [hovered, setHovered] = useState(false);
    const [keptExpanded, setKeptExpanded] = useState(false);
    const [railCount, setRailCount] = useState<number | null>(null);
    const panelOpenedFromPreview = useRecentPanelOpen(true);
    const { data: searchData, status: searchStatus } = useSearchData();
    const searchById = useMemo(() => new Map(searchData.map(item => [item.securityId, item])), [searchData]);
    useEffect(() => { repairRecentlyViewedSecurities(); }, []);
    useEffect(() => {
        if (searchStatus === 'success') migrateRecentSecurityIdentities(searchData);
    }, [pathname, searchData, searchStatus]);
    const preview = variant === 'preview';
    const rail = variant === 'rail';
    const compact = preview || rail;
    const expanded = hovered || keptExpanded || panelOpenedFromPreview;
    const displaySecurities = preview ? securities.slice(0, 3) : securities;

    useLayoutEffect(() => {
        const list = compactListsRef.current;
        if (!list) return;

        const measure = () => {
            if (!list.clientWidth) return;
            const rows = [...list.querySelectorAll('li')];
            for (const row of rows) {
                const link = row.querySelector('a');
                const button = row.querySelector('button');
                if (!link || !button) continue;
                // Use each label's content width even when the link has wrapped or clipped it.
                const textWidth = Array.from(link.querySelectorAll(':scope > span:not([data-logo-state])'), text => Math.max(text.scrollWidth, text.getBoundingClientRect().width))
                    .reduce((total, width) => total + width, 0);
                const style = getComputedStyle(link);
                const gap = parseFloat(style.columnGap) || 0;
                const logoInset = parseFloat(style.paddingInlineStart) || 0;
                const deleteRoom = Math.max(0, Math.floor(row.clientWidth - textWidth - gap - logoInset));
                row.toggleAttribute('data-delete-on-interaction', deleteRoom < button.offsetWidth);
                row.style.setProperty('--preview-delete-room', `${deleteRoom}px`);
            }

            if (rail) {
                const padding = parseFloat(getComputedStyle(list).paddingBlockEnd) || 0;
                const bottom = list.getBoundingClientRect().bottom - padding;
                const overflowIndex = rows.findIndex(row => row.getBoundingClientRect().bottom > bottom + 0.5);
                const visibleCount = overflowIndex < 0 ? rows.length : overflowIndex;
                const active = document.activeElement;
                if (rows.slice(visibleCount).some(row => row.contains(active))) {
                    document.getElementById(headingId)?.focus({ preventScroll: true });
                }
                rows.forEach((row, index) => row.toggleAttribute('inert', index >= visibleCount));
                setRailCount(visibleCount);
            }
        };

        measure();
        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', measure);
            return () => window.removeEventListener('resize', measure);
        }
        let frame = 0;
        const observer = new ResizeObserver(() => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
        });
        observer.observe(list);
        list.querySelectorAll('a > span').forEach(text => observer.observe(text));
        return () => {
            observer.disconnect();
            cancelAnimationFrame(frame);
        };
    }, [variant, rail, snapshot, headingId]);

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
                        const nextRow = row?.nextElementSibling;
                        const nextButton = nextRow?.hasAttribute('inert') ? null : nextRow?.querySelector('button');
                        const nextFocus = compact && (nextButton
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

    return (
        <section className={`recent-securities ${rail ? styles.rail : preview ? styles.preview : 'space-y-3'}`} aria-labelledby={headingId}
            data-recent-preview={preview || undefined} data-recent-expanded={preview ? expanded : undefined}
            onPointerEnter={preview ? event => { if (event.pointerType === 'mouse') setHovered(true); } : undefined}
            onPointerLeave={preview ? event => { if (event.pointerType === 'mouse') setHovered(false); } : undefined}
            onFocus={preview ? event => {
                if (event.target.matches(':focus-visible') && event.target.getAttribute('aria-controls') !== moreRecordsId) setKeptExpanded(true);
            } : undefined}
            onBlur={preview ? event => {
                if (!event.currentTarget.contains(event.relatedTarget)) setKeptExpanded(false);
            } : undefined}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                    <h2 id={headingId} tabIndex={compact ? -1 : undefined} className="text-base font-semibold">최근 본 종목</h2>
                    {mounted && <span className={styles.count}>
                        {rail && railCount !== null && railCount < securities.length ? `${railCount} / ` : ''}{securities.length}개
                    </span>}
                </div>
                {!compact && securities.length > 0 && <button type="button" onClick={() => clearRecentlyViewedSecurities()}
                    className="min-h-9 text-xs text-muted-foreground hover:text-foreground">전체 삭제</button>}
            </div>
            {!mounted ? <p className="py-4 text-sm text-muted-foreground" role="status">최근 본 종목을 불러오는 중…</p>
                : securities.length === 0 ? <p className="py-4 text-sm text-muted-foreground">종목을 둘러보면 이곳에 표시됩니다.</p>
                : compact ? <div ref={compactListsRef} className={rail ? styles.railListViewport : undefined}>
                    {renderList(displaySecurities)}
                    {preview && <div id={moreRecordsId} className={styles.extraRecords} inert={!expanded}>
                        <div className={styles.extraRecordsClip}>
                            {securities.length > 3 && renderList(securities.slice(3, 5), '추가 최근 본 종목')}
                        </div>
                    </div>}
                </div> : renderList(displaySecurities)}
            {preview && securities.length > 0 && <RecentPanelTrigger className={styles.allRecords}
                previewDisclosure={expanded ? undefined : { controls: moreRecordsId, expand: () => setKeptExpanded(true) }}>
                <span className={styles.allRecordsLabel} aria-hidden={!expanded}>전체 기록 보기</span>
                <ChevronDown size={16} aria-hidden="true" />
            </RecentPanelTrigger>}
        </section>
    );
}
