import { cache } from "react";
import { getCompanyRankingPage } from "@/lib/data/company";
import { getSecurityRanksPage } from "@/lib/data/security";
import { getMarketCsvMetadata } from "@/lib/data/market-csv";
import { pageUrl } from "@/config/site";
import { compareBusinessValues, isBusinessDay } from "./business-analysis";
import type { MarketCsvMetadata } from "./csv/market";
import { rankingColumns } from "./csv/ranking";
import { getRankingDownloadUrl } from "./ranking-download";
import { rankingMarketName, scopedRankingPagePath } from "./ranking-page-address";
import { createRankingRows, formatRankingValue, RANKING_METRICS, type RankingMetric, type RankingPublication, type RankingRow, type RankingScope } from "./ranking-view";
import type { StaticCsvSource } from "./static-build/types";
import { breadcrumbs, dataset, siteStructuredData } from "./structured-data";

export const rankingPage = cache(async (metric: RankingMetric, company: boolean, page: number, scopeKey: string, revision?: string) => {
  const [snapshot, marketCsv] = await Promise.all([
    company ? getCompanyRankingPage(page, revision) : getSecurityRanksPage(metric, page, "asc", scopeKey, revision),
    getMarketCsvMetadata(),
  ]);
  const scope = company ? "company" as const : "security" as const;
  return { snapshot, marketCsv, rows: createRankingRows(snapshot.items, metric, scope), scope };
});

type RankingContext = {
  scopeKey: string; currentPage: number; totalCount: number; rows: RankingRow[];
  publication: RankingPublication | null; marketCsv: MarketCsvMetadata | null; published: boolean;
};

type Ranked = RankingRow & { rank: number; href: string };
function currentRows({ published, publication, scopeKey, rows, totalCount }: RankingContext) {
  if (!published || !publication || publication.scopeKey !== scopeKey || !isBusinessDay(publication.asOf) || !totalCount) return [];
  // Never substitute array offsets for official ranks, even on subsequent pages or in a tie.
  return rows.filter((row): row is Ranked => row.rank != null && Number.isSafeInteger(row.rank) && row.rank > 0 && !!row.href);
}

function comparable(row: RankingRow, date: string) {
  return row.metricDate === date && (row.scope !== "company" || row.completeness === "complete")
    && compareBusinessValues(row.value, 0) != null;
}

export function rankingDescription(context: RankingContext & { title: string }) {
  const { title, publication, currentPage, marketCsv, totalCount } = context;
  const rows = currentRows(context);
  const date = publication?.asOf;
  const first = rows[0];
  if (!first || !date) return `${title}. 순위의 공개 기준과 지표별 조회 범위를 확인하세요.`;
  const company = first.scope === "company";
  const info = RANKING_METRICS[first.metric];
  const highlights = rows.slice(0, 3).map(row => {
    const place = `${row.rank.toLocaleString("ko-KR")}위 ${row.name}`;
    if (!comparable(row, date)) return place;
    const formatted = formatRankingValue(row.metric, row.value);
    return `${place} ${formatted}${/[조억만]$/.test(formatted) ? " 원" : ""}`;
  });
  const order = info.sortHint ? " (낮은 배수부터)" : "";
  const total = totalCount.toLocaleString("ko-KR");
  const download = company && currentPage === 1 && marketCsv?.rowCount && isBusinessDay(marketCsv.date)
    ? "전 종목 주가·거래량과 지표 7개를 CSV 한 파일로 내려받아 엑셀에서 비교하세요."
    : `전체 ${total}개 ${company ? "기업" : "종목"}의 순위 CSV를 내려받고 ${company ? "기업별 구성 비중" : "종목별 " + info.label + " 추이"}도 확인하세요.`;
  return `${date} ${title}${order}. ${highlights.join(", ")}. ${download}`;
}

export function rankingStructuredData({ scope, metric, scopeKey, currentPage, basePath, totalCount, rows = [],
  publication, marketCsv, staticCsvSource, documentScope, published }: {
  scope: RankingScope; metric: RankingMetric; basePath: string;
  staticCsvSource?: StaticCsvSource; documentScope?: string;
} & RankingContext) {
  const company = scope === "company";
  const home = company && currentPage === 1;
  const info = RANKING_METRICS[metric];
  const title = `${rankingMarketName(scopeKey)} ${company ? "기업 합산" : "종목별"} ${info.title}`;
  const pathFor = (page: number) => {
    const path = scopedRankingPagePath(basePath, documentScope ?? "krx-all", page);
    return !documentScope && scopeKey !== "krx-all" ? `${path}?scope=${encodeURIComponent(scopeKey)}` : path;
  };
  const nodes: Record<string, object> = {};
  if (home) {
    nodes.site = siteStructuredData;
    if (marketCsv && marketCsv.rowCount > 0 && isBusinessDay(marketCsv.date)) {
      const { date, rowCount, url } = marketCsv;
      nodes.market = dataset({
        path: "/", id: "market-download", name: `코스피·코스닥 전 종목 주가와 투자 지표 (${date})`,
        description: `${date} 기준 상장 종목 ${rowCount.toLocaleString("ko-KR")}개의 시가·고가·저가·종가와 거래량, 7개 지표의 값·관측일·제공 상태와 종목 순위를 한 파일에 담은 시장 전체 CSV입니다.`,
        temporalCoverage: date, download: url,
        variableMeasured: ["시가", "고가", "저가", "종가", "거래량", "시가총액", "PER", "PBR", "EPS", "BPS", "배당수익률", "주당배당금"],
      });
    }
  } else {
    const trail = [{ name: company ? title : "홈", path: "/" }];
    if (!company) trail.push({ name: title, path: pathFor(1) });
    if (currentPage > 1) trail.push({ name: `${currentPage}페이지`, path: pathFor(currentPage) });
    nodes.breadcrumbs = breadcrumbs(trail);
  }

  // The download covers the entire ranking, regardless of the current page.
  if (currentPage === 1 && published && totalCount > 0 && publication?.scopeKey === scopeKey && isBusinessDay(publication.asOf)) {
    const columns = rankingColumns(scope, metric);
    const download = staticCsvSource?.url ?? getRankingDownloadUrl(scope, metric, { scopeKey, revision: publication.revision });
    nodes.ranking = dataset({
      path: pathFor(1), id: "ranking-download", name: title,
      description: `${publication.asOf} 기준 ${title}입니다. ${totalCount.toLocaleString("ko-KR")}개 ${company ? "기업" : "종목"}의 전체 순위를 한 파일로 내려받을 수 있습니다. CSV 열은 ${columns.join("·")}입니다.`,
      temporalCoverage: publication.asOf, variableMeasured: columns, download,
    });
  }
  const context = { scopeKey, currentPage, totalCount, publication, marketCsv, published, rows };
  const ranked = currentRows(context);
  if (publication && ranked.length) {
    const url = pageUrl(pathFor(currentPage));
    const name = title + (currentPage === 1 ? "" : ` · ${currentPage}페이지`);
    const series = {
      // All pages of a market/metric describe one list, but each publishes only its own visible rows.
      "@type": "ItemList", "@id": pageUrl(pathFor(1)) + "#ranking", name: title, numberOfItems: totalCount,
      itemListElement: ranked.map(row => ({
        "@type": "ListItem", position: row.rank, name: row.name, url: pageUrl(row.href),
        ...(comparable(row, publication.asOf) && { item: {
          "@type": "Observation", name: row.name + (company ? " 기업 합산 " : " ") + info.label,
          observationAbout: { "@id": pageUrl(company ? row.href : row.securityHref ?? row.href) + "#subject" },
          observationDate: row.metricDate, value: String(row.value), unitText: info.unit,
        } }),
      })),
    };
    const page = { description: rankingDescription({ ...context, title: name }), mainEntity: series,
      hasPart: [nodes.market, nodes.ranking].flatMap(data => data && "@id" in data ? [{ "@id": data["@id"] }] : []) };
    if (home) {
      nodes.site = { ...siteStructuredData, "@graph": siteStructuredData["@graph"].map(node =>
        node["@type"] === "WebPage" ? { ...node, ...page } : node) };
    } else {
      nodes.page = { "@context": "https://schema.org", "@type": "CollectionPage", "@id": url + "#webpage", url,
        name, inLanguage: "ko-KR", isPartOf: { "@id": pageUrl("/") + "#website" },
        breadcrumb: { "@id": url + "#breadcrumb" }, ...page };
    }
  }
  return nodes;
}
