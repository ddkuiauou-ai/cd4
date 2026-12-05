"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./ranking-view.module.css";

export function RankingIdentityLayout({ className, children }: { className: string; children: ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const table = container?.querySelector("table");
    if (!container || !table) return;
    const identities = Array.from(table.querySelectorAll<HTMLElement>(`.${styles.identity}`));
    if (!identities.length) return;

    let width = container.getBoundingClientRect().width;
    let frame: number | null = null;
    const measure = () => {
      frame = null;
      if (!width) {
        table.dataset.identityLayout = "stacked";
        return;
      }

      // Check the actual rendered width of every name and code in the inline layout.
      table.dataset.identityLayout = "inline";
      const fits = identities.every(identity => {
        const code = identity.lastElementChild?.getBoundingClientRect();
        const cell = identity.getBoundingClientRect();
        return code && code.left >= cell.left && code.right <= cell.right;
      });
      if (!fits) table.dataset.identityLayout = "stacked";
    };
    const schedule = () => {
      if (frame === null) frame = requestAnimationFrame(measure);
    };
    const updateWidth = (nextWidth: number) => {
      if (width === nextWidth) return;
      width = nextWidth;
      schedule();
    };
    const onResize = () => updateWidth(container.getBoundingClientRect().width);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(([entry]) => updateWidth(entry.contentRect.width));
    if (observer) observer.observe(container);
    else window.addEventListener("resize", onResize);

    const fonts = document.fonts;
    fonts?.addEventListener("loadingdone", schedule);
    fonts?.addEventListener("loadingerror", schedule);
    measure();

    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      if (observer) observer.disconnect();
      else window.removeEventListener("resize", onResize);
      fonts?.removeEventListener("loadingdone", schedule);
      fonts?.removeEventListener("loadingerror", schedule);
    };
  }, [children]);

  return <div ref={containerRef} className={className}>{children}</div>;
}
