import type { Metadata } from "next";
import { dashboardLabel, pageUrl, siteConfig } from "@/config/site";
import { companyPath, securityPath } from "./entity-paths";
import { companyPage, securityPage } from "./detail-search";
import { parseRankingPageSegment, rankingMarketName } from "./ranking-page-address";
import { RANKING_METRICS, type RankingMetric, type RankingSearch } from "./ranking-view";
import { rankingDescription, rankingPage } from "./ranking-structured-data";

export function businessMetadata(title: string, description: string, path: string): Metadata {
  const canonical = pageUrl(path);
  return {
    title, description,
    alternates: { canonical },
    openGraph: {
      title, description, url: canonical, siteName: siteConfig.name, type: "website", locale: "ko_KR",
      images: [siteConfig.ogImage],
    },
    twitter: { card: "summary_large_image", title, description, images: [siteConfig.ogImage] },
  };
}

/** Use the same rows as the rendered page, including revision and scope gates. */
export async function rankingMetadata(metric: RankingMetric | null, path: string, search: RankingSearch = {}): Promise<Metadata> {
  const { page, scopeKey } = parseRankingPageSegment(path.split("/")[2] || "1");
  const queryScope = metric && typeof search.scope === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(search.scope)
    ? search.scope : "krx-all";
  const scope = scopeKey ?? queryScope;
  const canonicalPath = !scopeKey && scope !== "krx-all" ? `${path}?scope=${encodeURIComponent(scope)}` : path;
  const suffix = page > 1 ? ` · ${page}페이지` : "";
  const title = `${rankingMarketName(scope)} ${metric ? "종목별 " + RANKING_METRICS[metric].title : "기업 합산 시가총액 순위"}${suffix}`;
  const home = !metric && page === 1;
  const revision = typeof search.revision === "string" ? search.revision : undefined;
  const { snapshot, marketCsv, rows } = await rankingPage(metric ?? "marketcap", !metric, page, scope, revision);
  const description = rankingDescription({ title, rows, scopeKey: scope, currentPage: page, marketCsv,
    totalCount: snapshot.totalCount, publication: snapshot.publication, published: snapshot.state === "published" && !snapshot.revisionChanged });
  const metadata = businessMetadata(home && marketCsv?.rowCount ? `${title} · 전 종목 주가 CSV 다운로드` : title, description, canonicalPath);
  const verification = process.env.GOOGLE_SITE_VERIFICATION?.trim();
  if (home && verification) metadata.verification = { google: verification };
  return metadata;
}

function missingMetadata(title: string): Metadata {
  return { title, robots: { index: false, follow: true }, alternates: { canonical: null }, openGraph: null, twitter: null };
}

export async function securityMetadata(code: string, metric: RankingMetric, search: RankingSearch = {}): Promise<Metadata> {
  const period = Array.isArray(search.period) ? search.period[0] : search.period;
  const data = await securityPage(code, metric, period || undefined);
  if (!data) return missingMetadata("종목을 찾을 수 없습니다");
  const { title, description } = data.answer.metricPage;
  return businessMetadata(title, description, securityPath(data.security, metric));
}

export async function companyMetadata(code: string, marketcapDetail = false): Promise<Metadata> {
  const data = await companyPage(code);
  if (!data) return missingMetadata("회사를 찾을 수 없습니다");
  const { title, description } = marketcapDetail ? data.answer.metricPage : data.answer.overview;
  return businessMetadata(title, description, companyPath(data.company, marketcapDetail ? "marketcap" : undefined));
}

export const dashboardMetadata = businessMetadata(`${dashboardLabel} · 국내 주식 지표별 상위 종목과 장 마감`, "전광판에서 국내 주식의 지표별 상위 종목, 1년 전 1위, 가치·배당 종합 순위와 장 마감 결과를 확인하세요.", "/dashboard");
