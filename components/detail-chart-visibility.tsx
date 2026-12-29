'use client';

import { Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { PendingChart } from './record-loading';
import { getReadingTarget } from './page-navigation';

export function observeApproach(element: HTMLElement, onApproach: () => void) {
  if (!window.IntersectionObserver) {
    onApproach();
    return;
  }
  const observer = new window.IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    onApproach();
  }, { rootMargin: '320px 0px' });
  observer.observe(element);
  return () => observer.disconnect();
}

type RecordPosition = { url: string; id: string; top: number };

export function currentRecordPosition(): RecordPosition | undefined {
  if (!window.scrollY) return;
  const target = getReadingTarget(Array.from(document.querySelectorAll<HTMLElement>('section.investor-record[id]')));
  if (target) return { url: window.location.href, id: target.id, top: target.getBoundingClientRect().top };
}

export function rememberRecordPosition(position: RecordPosition | undefined) {
  if (position) window.history.replaceState({ ...window.history.state, detailRecordPosition: position }, '');
}

// The requested section can move while the charts above it hydrate. Follow
// the fragment or restored reading position until the reader takes control.
export function useStaticRecordAnchor(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !window.ResizeObserver) return;
    let observer: ResizeObserver | undefined;
    let frame = 0;
    const stop = () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
    const follow = (position?: RecordPosition) => {
      stop();
      const id = position?.id ?? window.location.hash.slice(1);
      const record = id && document.getElementById(id === 'history-preview' ? 'indicators' : id);
      if (!record || !record.matches('section.investor-record') || !record.parentElement) return;
      observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (!record.isConnected) return;
          if (position && window.location.href === position.url) {
            const delta = record.getBoundingClientRect().top - position.top;
            if (Math.abs(delta) >= 1) window.scrollBy({ top: delta, behavior: 'instant' });
          } else if (!position && location.hash === '#' + id) {
            const target = id === 'history-preview' ? document.getElementById(id) ?? record : record;
            target.scrollIntoView({ block: 'start', behavior: 'instant' });
          }
        });
      });
      observer.observe(record.parentElement);
    };
    const fragment = () => follow();
    const restore = () => {
      const state = window.history.state;
      const position = state?.detailRecordPosition as RecordPosition | undefined;
      if (!position) return;
      const remaining = { ...state };
      delete remaining.detailRecordPosition;
      window.history.replaceState(remaining, '');
      if (position.url === window.location.href && Number.isFinite(position.top)) follow(position);
    };
    const onShow = (event: PageTransitionEvent) => { if (event.persisted) restore(); };
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type === 'back_forward') restore();
    else if (navigation?.type === 'navigate') fragment();
    window.addEventListener('pageshow', onShow);
    window.addEventListener('hashchange', fragment);
    const interrupts = ['wheel', 'pointerdown', 'touchstart', 'keydown'];
    for (const name of interrupts) window.addEventListener(name, stop, { capture: true, passive: true });
    return () => {
      stop();
      window.removeEventListener('pageshow', onShow);
      window.removeEventListener('hashchange', fragment);
      for (const name of interrupts) window.removeEventListener(name, stop, true);
    };
  }, [enabled]);
}

export function ChartWhenVisible({ children, fallback, onApproach, loadingLabel }: {
  children: ReactNode; fallback: ReactNode; onApproach?: () => void; loadingLabel?: string;
}) {
  const [visible, setVisible] = useState(false);
  const observe = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    return observeApproach(element, () => {
      onApproach?.();
      setVisible(true);
    });
  }, [onApproach]);

  // Once requested, announce the overlay instead of the placeholder's own loading text.
  const pending = loadingLabel
    ? <PendingChart label={loadingLabel}><div aria-hidden="true">{fallback}</div></PendingChart>
    : fallback;
  return <div ref={observe} className="min-w-0">
    {visible ? <Suspense fallback={pending}>{children}</Suspense> : fallback}
  </div>;
}
