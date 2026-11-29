"use client";
import { useEffect, useState } from "react";
import { SiteDocumentLink as Link } from "@/components/site-document-link";
import { usePathname } from "next/navigation";
import { Ellipsis, Home, ListOrdered, LoaderCircle, RotateCw, Search } from "lucide-react";
import { dashboardLabel } from "@/config/site";
import { useSearchData } from "@/components/search-data";
import { companyMarketCapPath, isRankingPath, marketCapRankings, metricRankings } from "@/lib/metric-navigation";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const moreRankings = [
  ...marketCapRankings.map(({ href, name }) => ({ href, label: name })),
  ...metricRankings,
];

export function BottomNavigation() {
  const pathname = usePathname();
  const rankingPath = pathname === "/" ? companyMarketCapPath : pathname;
  const [moreOpen, setMoreOpen] = useState(false);
  const { entryState } = useSearchData();
  const loading = entryState === "loading";
  const needsRetry = entryState === "retry";
  const Icon = loading ? LoaderCircle : needsRetry ? RotateCw : Search;

  useEffect(() => {
    if (!moreOpen) return;
    const desktop = window.matchMedia("(min-width: 768px)");
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setMoreOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [moreOpen]);

  return <nav className="bottom-navigation" aria-label="모바일 주 메뉴">
    <Link prefetch={false} href="/dashboard" aria-current={pathname.startsWith("/dashboard") ? "page" : undefined}>
      <Home size={20} aria-hidden="true" />{dashboardLabel}
    </Link>
    <Link prefetch={false} href="/" aria-current={isRankingPath(pathname) ? "page" : undefined}>
      <ListOrdered size={20} aria-hidden="true" />랭킹
    </Link>
    <button type="button" disabled={loading}
      aria-label={loading ? "기업·종목 검색 준비 중" : needsRetry ? "기업·종목 검색 다시 시도" : "검색"}
      onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        window.dispatchEvent(new Event("app:open-search"));
      }}>
      <Icon size={20} className={loading ? "search-loading-icon" : undefined} aria-hidden="true" />
      {loading ? "준비 중" : needsRetry ? "다시 시도" : "검색"}
    </button>
    <DropdownMenu modal={false} open={moreOpen} onOpenChange={setMoreOpen}>
      <DropdownMenuTrigger asChild>
        <button type="button"><Ellipsis size={20} aria-hidden="true" />더 보기</button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="bottom-navigation-more" side="top" align="end" sideOffset={14} collisionPadding={12} hideWhenDetached>
        {moreRankings.map(({ href, label }) => (
          <DropdownMenuItem key={href} asChild>
            <Link href={href} aria-current={rankingPath === href || rankingPath.startsWith(`${href}/`) ? "page" : undefined}>
              {label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  </nav>;
}
