import { Suspense } from "react";
import { DashboardArena } from "@/components/dashboard-arena";
import { SiteDocumentLink as Link } from "@/components/site-document-link";
import { StaticRevisionBoundary } from "@/components/static-revision-boundary";
import { dashboardLabel } from "@/config/site";
import { dashboardMetadata } from "@/lib/business-metadata";
import { getCompanyRankingPage } from "@/lib/data/company";
import { getDashboardArena } from "@/lib/data/dashboard-arena";
import { createRankingRows, type RankingSearch } from "@/lib/ranking-view";
import { isStaticBuild } from "@/lib/static-build/server";
import { readPageSearch } from "@/lib/static-page-search";
import { breadcrumbs, jsonLd } from "@/lib/structured-data";

export const metadata = dashboardMetadata;

export default async function DashboardPage({ searchParams }: { searchParams: Promise<RankingSearch> }) {
  const search = await readPageSearch(searchParams);
  const expectedRevision = typeof search.revision === "string" ? search.revision : undefined;
  const snapshot = await getCompanyRankingPage(1, expectedRevision);
  const publication = snapshot.publication;
  const usable = snapshot.state === "published" && !snapshot.revisionChanged;
  const rows = usable ? createRankingRows(snapshot.items, "marketcap", "company") : [];
  const arena = publication && rows.length ? await getDashboardArena(publication.asOf) : null;

  const body = <>
    <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(breadcrumbs([
      { path: "/", name: "홈" }, { path: "/dashboard", name: dashboardLabel },
    ]))} />
    <h1 className="sr-only">{dashboardLabel}</h1>
    {arena && publication ? (
      <DashboardArena data={arena} companyRows={rows}
        market={publication.scopeKey === "krx-all" ? "코스피 · 코스닥 전체" : publication.scopeKey}
        date={publication.asOf} />
    ) : (
      <div className="empty-state" role="status">
        {snapshot.revisionChanged ? <>
          <h2 className="section-heading">자료가 갱신되었습니다</h2>
          <p className="data-note mt-2">최신 자료로 대회장을 다시 열어 주세요.</p>
          <Link prefetch={false} href="/dashboard" className="inline-block mt-5 underline underline-offset-4">최신 자료 보기</Link>
        </> : <>
          <h2 className="section-heading">{usable ? "공개된 순위 대상은 0개입니다" : "아직 공개된 회사 순위가 없습니다"}</h2>
          <Link prefetch={false} href="/" className="inline-block mt-5 underline underline-offset-4">랭킹으로 이동 →</Link>
        </>}
      </div>
    )}
  </>;

  return isStaticBuild() ? <Suspense fallback={body}><StaticRevisionBoundary revision={publication?.revision ?? null}>{body}</StaticRevisionBoundary></Suspense> : body;
}
