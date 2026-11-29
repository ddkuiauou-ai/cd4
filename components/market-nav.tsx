"use client";
import { SiteDocumentLink as Link } from "@/components/site-document-link";
import { useEffect, useId, useRef } from "react";
import { usePathname } from "next/navigation";
import { companyMarketCapPath, marketCapRankings, metricRankings, RANKING_METRIC_NAV_ID, securityMarketCapPath } from "@/lib/metric-navigation";
import { cn } from "@/lib/utils";
import type { RankingMetric, RankingScope } from "@/lib/ranking-view";
import styles from "./ranking-view.module.css";

interface MarketNavProps {
  className?: string;
  metric?: RankingMetric;
  scope?: RankingScope;
  scopeKey?: string;
}

export function MarketNav({ className, metric, scope, scopeKey = "krx-all" }: MarketNavProps) {
  const navRef = useRef<HTMLElement>(null);
  const marketCapLabelId = useId();
  const pathname = usePathname();
  let activePath = pathname === "/" ? companyMarketCapPath : pathname;
  if (metric && metric !== "marketcap") activePath = `/${metric}`;
  if (metric === "marketcap" && scope) {
    activePath = scope === "company" ? companyMarketCapPath : securityMarketCapPath;
  }
  const marketQuery = scopeKey === "krx-all" ? "" : `?scope=${encodeURIComponent(scopeKey)}`;

  useEffect(() => {
    const nav = navRef.current;
    const firstItem = nav?.firstElementChild;
    const lastItem = nav?.lastElementChild;
    if (!nav || !firstItem || !lastItem) return;

    const updateScrollHint = () => {
      const hasOverflow = nav.clientWidth > 0 && nav.scrollWidth > nav.clientWidth;
      const bounds = nav.getBoundingClientRect();
      nav.toggleAttribute("data-overflow-left", hasOverflow && firstItem.getBoundingClientRect().left < bounds.left - 1);
      nav.toggleAttribute("data-overflow-right", hasOverflow && lastItem.getBoundingClientRect().right > bounds.right + 1);
    };

    const syncLayout = () => {
      const selected = nav.querySelector<HTMLElement>('a[aria-current="page"]');
      if (selected && nav.clientWidth > 0 && nav.scrollWidth > nav.clientWidth) {
        const bounds = nav.getBoundingClientRect();
        const item = selected.getBoundingClientRect();
        // Scroll only this menu, preserving the page's vertical position.
        if (item.left < bounds.left + 6) nav.scrollLeft = Math.max(0, nav.scrollLeft + item.left - bounds.left - 6);
        else if (item.right > bounds.right - 6) nav.scrollLeft += item.right - bounds.right + 6;
      }
      updateScrollHint();
    };

    syncLayout();
    nav.addEventListener("scroll", updateScrollHint, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(syncLayout);
    observer?.observe(nav);
    for (const item of nav.children) observer?.observe(item);
    return () => {
      nav.removeEventListener("scroll", updateScrollHint);
      observer?.disconnect();
    };
  }, [activePath]);

  function renderRankingLink(item: (typeof marketCapRankings)[number]) {
    const active = activePath === item.href || activePath?.startsWith(`${item.href}/`);
    const href = item.href === companyMarketCapPath ? item.href : `${item.href}${marketQuery}`;
    return <Link key={item.href} href={href} prefetch={false} aria-current={active ? "page" : undefined} title={item.name}>{item.label}</Link>;
  }

  return (
    <nav ref={navRef} id={metric ? RANKING_METRIC_NAV_ID : undefined} tabIndex={metric ? -1 : undefined}
      className={cn(styles.metricNavigation, "hide-scrollbar", className)} aria-label="전체 순위 지표">
      <div className={styles.marketCapGroup} role="group" aria-labelledby={marketCapLabelId}>
        <span id={marketCapLabelId} className={styles.marketCapLabel}>시가총액</span>
        {marketCapRankings.map(renderRankingLink)}
      </div>
      {metricRankings.map(renderRankingLink)}
    </nav>
  );
}
