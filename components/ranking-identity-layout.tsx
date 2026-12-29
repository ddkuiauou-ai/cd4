"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./ranking-view.module.css";

// Measure the labels in their current layout. Switching the whole table to
// inline just to test it forces two layouts whenever a single name is too long.
function labelsFit(identities: HTMLElement[]) {
  const firstLink = identities[0].parentElement;
  if (!firstLink) return false;
  const gap = parseFloat(window.getComputedStyle(identities[0]).columnGap);
  const arrowGap = parseFloat(window.getComputedStyle(firstLink).columnGap);
  return identities.every(identity => {
    const name = identity.firstElementChild?.getBoundingClientRect();
    const code = identity.lastElementChild?.getBoundingClientRect();
    const link = identity.parentElement?.getBoundingClientRect();
    if (!name || !code || !link) return false;
    const arrow = identity.nextElementSibling?.getBoundingClientRect().width ?? 0;
    const available = link.right - name.left - (arrow ? arrow + arrowGap : 0);
    return name.width + gap + code.width <= available;
  });
}

export function RankingIdentityLayout({ className, children }: { className: string; children: ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const body = containerRef.current?.querySelector("tbody");
    if (!body) return;

    // A stationary mouse crosses many rows during a scroll. Only paint the
    // highlight on the row it settles on. Links and keyboard focus stay live.
    let row: HTMLTableRowElement | null = null;
    let resume = 0;
    const highlight = () => {
      resume = 0;
      row?.setAttribute("data-hovered", "");
    };
    const point = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !(event.target instanceof Element)) return;
      const next = event.target.closest("tr");
      if (row === next) return;
      row?.removeAttribute("data-hovered");
      row = next;
      if (!resume) highlight();
    };
    const leave = () => {
      row?.removeAttribute("data-hovered");
      row = null;
    };
    const pause = () => {
      if (!row) return;
      if (!resume) row.removeAttribute("data-hovered");
      window.clearTimeout(resume);
      resume = window.setTimeout(highlight, 160);
    };
    body.addEventListener("pointerover", point);
    body.addEventListener("pointerleave", leave);
    // A wheel can move the pointer onto another row before the first scroll event.
    body.addEventListener("wheel", pause, { passive: true });
    window.addEventListener("scroll", pause, { passive: true });
    return () => {
      body.removeEventListener("pointerover", point);
      body.removeEventListener("pointerleave", leave);
      body.removeEventListener("wheel", pause);
      window.removeEventListener("scroll", pause);
      window.clearTimeout(resume);
      leave();
    };
  }, [children]);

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
      const layout = width && labelsFit(identities) ? "inline" : "stacked";
      if (table.dataset.identityLayout !== layout) table.dataset.identityLayout = layout;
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
