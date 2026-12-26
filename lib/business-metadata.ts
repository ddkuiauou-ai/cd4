import { getStaticManifest, isStaticBuild, resolveStaticSecurity, resolveStaticCompany } from './static-build/server';
import type { Metadata } from "next";
import { and, eq, or } from "drizzle-orm";
import { db } from "@/db";
import * as schema from "@/db/schema-postgres";
import { companyPageText, dashboardLabel, siteConfig } from "@/config/site";
import { companyPath, securityPath } from './entity-paths';
import { getEntityRouteInventory } from './entity-route-inventory';
import { parseRankingPageSegment } from './ranking-page-address';
import { RANKING_METRICS } from './ranking-view';

type Search = Record<string, string | string[] | undefined>;
const detailDescriptions: Record<schema.MetricType, string> = {
  marketcap: "종목별 시가총액과 순위, 연도별 시총 변화와 주가·거래량을 살펴보세요.",
  per: "주가수익비율(PER) 추이와 분포를 살펴보고 주가와 주당순이익(EPS)의 변화를 비교하세요.",
  pbr: "주가순자산비율(PBR) 추이와 연말 주당순자산(BPS), 주가 변화를 함께 살펴보세요.",
  eps: "주당순이익(EPS)의 연도별 기록과 기간별 평균을 확인하고 주가 흐름과 비교하세요.",
  bps: "주당순자산(BPS)의 연말 기록과 성장률, 기간별 평균을 주가 흐름과 함께 살펴보세요.",
  div: "배당수익률 추이와 분포를 확인하고 주당배당금과 주가 변화에 따른 수익률을 비교하세요.",
  dps: "주당배당금(DPS)의 연도별 기록과 배당금이 바뀐 시점, 배당수익률 변화를 살펴보세요.",
};

export function businessMetadata(title: string, description: string, path: string): Metadata {
  const url = new URL(path, siteConfig.url);
  // Match this project's trailingSlash route convention, keeping query parameters.
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  const canonical = url.toString();
  return {
    title, description,
    alternates: { canonical },
    openGraph: {
      title, description, url: canonical, siteName: siteConfig.name, type: "website", locale: "ko_KR",
      images: [{ url: siteConfig.ogImage, width: 1200, height: 630, alt: siteConfig.name }],
    },
    twitter: { card: "summary_large_image", title, description, images: [siteConfig.ogImage] },
  };
}

/** Route metadata describes its identity and purpose, never reconstructs official results. */
export function rankingMetadata(metric: schema.MetricType | null, path: string, search: Search = {}): Metadata {
  const { page, scopeKey } = parseRankingPageSegment(path.split("/")[2] || "1");
  const queryScope = metric && typeof search.scope === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(search.scope)
    ? search.scope : "krx-all";
  const scope = scopeKey ?? queryScope;
  const canonicalPath = !scopeKey && scope !== "krx-all" ? `${path}?scope=${encodeURIComponent(scope)}` : path;
  const market = scope === "krx-all" ? "코스피·코스닥" : scope === "kospi" ? "코스피" : scope === "kosdaq" ? "코스닥" : scope;
  const suffix = page > 1 ? ` · ${page}페이지` : "";
  const info = metric && RANKING_METRICS[metric];
  const title = `${market} ${info ? "종목별 " + info.title : "기업 합산 시가총액 순위"}${suffix}`;
  const description = info
    ? `${market} 종목별 ${info.columnLabel ?? info.label} 순위${suffix}. 기준일의 지표값, 순위 변동과 종가를 비교하고 전체 순위를 CSV로 내려받으세요.`
    : `${market} 기업 합산 시가총액 순위${suffix}. 보통주와 우선주의 시가총액을 합산한 기업 순위와 대표 보통주의 종가, 등락률을 확인하세요.`;
  return businessMetadata(title, description, canonicalPath);
}

function decodedIdentity(code: string): string | null {
  try { return decodeURIComponent(code); } catch { return null; }
}

async function securityIdentity(code: string) {
  if (isStaticBuild()) return resolveStaticSecurity(code);
  const decoded = decodedIdentity(code);
  if (!decoded) return null;
  const columns = { securityId: true, companyId: true, name: true, korName: true, ticker: true, exchange: true } as const;
  const identity = await db.query.security.findFirst({ columns, where: eq(schema.security.securityId, decoded) });
  if (identity) return identity;
  const separator = decoded.indexOf(".");
  const where = separator > 0
    ? and(eq(schema.security.exchange, decoded.slice(0, separator)), eq(schema.security.ticker, decoded.slice(separator + 1)))
    : or(eq(schema.security.name, decoded), eq(schema.security.korName, decoded), eq(schema.security.ticker, decoded));
  const matches = await db.query.security.findMany({ columns, where, limit: 2 });
  return matches.length === 1 ? matches[0] : null;
}

function missingMetadata(title: string): Metadata {
  return { title, robots: { index: false, follow: true }, alternates: { canonical: null }, openGraph: null, twitter: null };
}

export async function securityMetadata(code: string, metric: schema.MetricType): Promise<Metadata> {
  const identity = await securityIdentity(code);
  if (!identity) return missingMetadata("종목을 찾을 수 없습니다");
  const name = identity.korName || identity.name;
  // The export already froze aliases across the full inventory, including delisted securities.
  const path = securityPath(isStaticBuild() ? identity : {
    ...identity, routeCode: (await getEntityRouteInventory()).securities.get(identity.securityId) ?? null,
  }, metric);
  return businessMetadata(`${name}(${identity.ticker}) ${RANKING_METRICS[metric].label} 추이와 이력`,
    `${name}(${identity.exchange} ${identity.ticker})의 ${detailDescriptions[metric]}`, path);
}

export async function companyMetadata(code: string, marketcapDetail = false): Promise<Metadata> {
  const decoded = decodedIdentity(code);
  if (!decoded) return missingMetadata("회사를 찾을 수 없습니다");
  const columns = { companyId: true, name: true, korName: true } as const;
  let identity = isStaticBuild() ? resolveStaticCompany(code) : await db.query.company.findFirst({ columns, where: eq(schema.company.companyId, decoded) });
  if (!identity && !isStaticBuild()) {
    const security = await securityIdentity(code);
    if (security?.companyId) identity = await db.query.company.findFirst({ columns, where: eq(schema.company.companyId, security.companyId) });
  }
  if (!identity) return missingMetadata("회사를 찾을 수 없습니다");
  const name = identity.korName || identity.name;
  const routeCode = isStaticBuild() ? getStaticManifest().companyRoutes[identity.companyId] ?? null
    : (await getEntityRouteInventory()).companies.get(identity.companyId) ?? null;
  const { title, description } = companyPageText(name, routeCode, !marketcapDetail);
  return businessMetadata(title, description, companyPath({ ...identity, routeCode }, marketcapDetail ? "marketcap" : undefined));
}

export const dashboardMetadata = businessMetadata(`${dashboardLabel} · 국내 주식 지표별 상위 종목과 장 마감`, "전광판에서 국내 주식의 지표별 상위 종목, 1년 전 1위, 가치·배당 종합 순위와 장 마감 결과를 확인하세요.", "/dashboard");
