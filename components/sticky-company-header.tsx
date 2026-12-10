"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import CompanyLogo from './CompanyLogo';

interface StickyCompanyHeaderProps {
    displayName: string;
    logoKey?: string | null;
    titleSuffix: string;
    titleAction?: ReactNode;
    actions?: ReactNode;
    outlineAction?: ReactNode;
    historyAction?: ReactNode;
    compactActions?: boolean;
    className?: string;
}

export function StickyCompanyHeader({ displayName, logoKey, titleSuffix, titleAction,
    actions, outlineAction, historyAction, compactActions = false, className }: StickyCompanyHeaderProps) {
    const sentinel = useRef<HTMLDivElement>(null);
    const bar = useRef<HTMLDivElement>(null);
    const [pinned, setPinned] = useState(false);
    const [offset, setOffset] = useState(80);

    useEffect(() => {
        const header = document.querySelector<HTMLElement>('[data-site-header]');
        if (!header) return;
        const measure = () => setOffset(Math.round(header.getBoundingClientRect().height));
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(header);
        return () => observer.disconnect();
    }, []);
    useLayoutEffect(() => {
        const node = sentinel.current;
        if (!node) return;
        // Size the pinned header before the peer return measures its reading position.
        const update = () => setPinned(node.getBoundingClientRect().top <= offset);
        update();
        const observer = new IntersectionObserver(update, { rootMargin: `-${offset}px 0px 0px 0px` });
        observer.observe(node);
        window.addEventListener('scroll', update, { passive: true });
        return () => { observer.disconnect(); window.removeEventListener('scroll', update); };
    }, [offset]);
    useEffect(() => {
        const node = bar.current;
        if (!node) return;
        const measure = () => {
            const height = node.getBoundingClientRect().height;
            document.documentElement.style.setProperty('--detail-header-height', `${height}px`);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => { observer.disconnect(); document.documentElement.style.removeProperty('--detail-header-height'); };
    }, []);
    return <>
        <div ref={sentinel} aria-hidden="true" className="h-px" />
        <div ref={bar} data-detail-header data-pinned={pinned || undefined} className={cn('sticky z-30 bg-background py-2', pinned && 'border-b border-border', className)}
            style={{ top: offset }}>
            <div data-detail-header-row className={cn('flex min-w-0 items-center justify-between gap-3', (historyAction || compactActions) && 'flex-wrap gap-y-2')}>
                <div data-detail-title-group className={cn('flex min-w-0 items-center gap-3', compactActions ? 'max-w-full flex-[1_1_12rem]'
                    : historyAction && 'max-w-full flex-auto')}>
                    <CompanyLogo logoKey={logoKey} size={pinned ? 32 : 44} className="max-sm:[--company-logo-size:32px]" />
                    <div className="min-w-0">
                        <h1 className={cn('break-keep [overflow-wrap:anywhere] font-bold tracking-tight',
                            !historyAction && !compactActions && 'sm:[overflow-wrap:normal]',
                            pinned ? 'text-lg sm:text-xl' : 'text-2xl sm:text-[32px]')}>
                            {displayName}<span className={cn('detail-title-suffix mt-1 block text-sm font-medium text-muted-foreground sm:ml-2 sm:mt-0 sm:inline',
                                titleAction && 'max-md:sr-only')}>{titleSuffix}</span>
                        </h1>
                    </div>
                    {titleAction}
                </div>
                {historyAction || compactActions || outlineAction ? <div data-detail-header-actions className={cn('ms-auto flex max-w-full items-start justify-end gap-2',
                    compactActions ? 'shrink-0' : 'flex-wrap')}>
                    {outlineAction}
                    {actions && <div className="detail-share shrink-0">{actions}</div>}
                    {historyAction}
                </div> : actions && <div data-detail-header-actions className="detail-share shrink-0">{actions}</div>}
            </div>
        </div>
    </>;
}
