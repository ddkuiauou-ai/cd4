'use client';

import { Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { PendingChart } from './record-loading';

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

// The requested section can move while the charts above it hydrate. Follow
// the fragment only until the reader takes control of the page.
export function useStaticRecordAnchor(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !window.ResizeObserver) return;
    let observer: ResizeObserver | undefined;
    let frame = 0;
    const stop = () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
    const follow = () => {
      stop();
      const id = window.location.hash.slice(1);
      const record = id && document.getElementById(id === 'history-preview' ? 'indicators' : id);
      if (!record || !record.matches('section.investor-record') || !record.parentElement) return;
      observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (record.isConnected && location.hash === '#' + id) {
            const target = id === 'history-preview' ? document.getElementById(id) ?? record : record;
            target.scrollIntoView({ block: 'start', behavior: 'instant' });
          }
        });
      });
      observer.observe(record.parentElement);
    };
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type === 'navigate') follow();
    window.addEventListener('hashchange', follow);
    const interrupts = ['wheel', 'pointerdown', 'touchstart', 'keydown'];
    for (const name of interrupts) window.addEventListener(name, stop, { capture: true, passive: true });
    return () => {
      stop();
      window.removeEventListener('hashchange', follow);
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
