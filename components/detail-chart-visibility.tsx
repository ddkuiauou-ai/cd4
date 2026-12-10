'use client';

import { Suspense, useCallback, useState, type ReactNode } from 'react';
import { PendingChart } from './record-loading';

export function ChartWhenVisible({ children, fallback, onApproach, loadingLabel }: {
  children: ReactNode; fallback: ReactNode; onApproach?: () => void; loadingLabel?: string;
}) {
  const [visible, setVisible] = useState(false);
  const observe = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    if (!window.IntersectionObserver) {
      onApproach?.();
      setVisible(true);
      return;
    }
    const observer = new window.IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      onApproach?.();
      setVisible(true);
    }, { rootMargin: '320px 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [onApproach]);

  return <div ref={observe} className="min-w-0">
    {visible ? <Suspense fallback={loadingLabel ? <PendingChart label={loadingLabel}>{fallback}</PendingChart> : fallback}>
      {children}
    </Suspense> : fallback}
  </div>;
}
