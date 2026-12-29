import { SiteDocumentLink as Link } from "@/components/site-document-link";
import Image from "next/image";
import { rankingImage } from "@/config/site";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { CsvDownloadButton } from "@/components/CsvDownloadButton";
import { RecentSecuritiesSidebar } from "@/components/recent-securities-sidebar";
import { ServerTable } from "@/components/server-table";
import { Pager } from "@/components/pager";
import { MarketCsvDownload } from "@/components/market-csv-download";
import type { MarketCsvMetadata } from "@/lib/csv/market";
import { rankingMarketName, scopedRankingPagePath } from "@/lib/ranking-page-address";
import { usesStaticDocuments } from "@/components/site-document-link";
import { MarketNav } from "@/components/market-nav";
import { RANKING_METRICS, type RankingMetric, type RankingScope, type RankingPublication } from "@/lib/ranking-view";
import type { RankingTableRow } from "@/lib/ranking-quote-layout";
import styles from "./ranking-view.module.css";
import bottom from "./ranking-bottom.module.css";
import type { StaticCsvSource } from "@/lib/static-build/types";

export interface RankingPageViewProps {
  rows: RankingTableRow[];
  metric: RankingMetric;
  scope: RankingScope;
  latestDate: string | null;
  totalCount: number;
  currentPage: number;
  totalPages: number;
  basePath: string;
  publication?: RankingPublication | null;
  state?: "published" | "unpublished";
  revisionChanged?: boolean;
  scopeKey?: string;
  staticCsvSource?: StaticCsvSource;
  marketCsv?: MarketCsvMetadata | null;
  structuredData?: ReactNode;
  feedback?: { title: string; description?: string; alert?: boolean; busy?: boolean; action?: ReactNode };
}

const formatDate = (date: string | null) => date && date !== "N/A" ? date.replaceAll("-", ".") : "정보 없음";

export function RankingPageView({ rows, metric, scope, latestDate, totalCount, currentPage, totalPages, basePath,
  publication, state = "published", revisionChanged = false, scopeKey = "krx-all", staticCsvSource, marketCsv, feedback, structuredData }: RankingPageViewProps) {
  const isCurrent = state === "published" && !revisionChanged && !feedback;
  const home = scope === "company" && currentPage === 1;
  const referenceDate = isCurrent ? publication?.asOf ?? latestDate : null;
  const definition = RANKING_METRICS[metric];
  const revision = publication?.revision;
  const query = new URLSearchParams({ ...(revision ? { revision } : {}), ...(scope === "security" ? { scope: scopeKey } : {}) }).toString();
  const refreshBase = usesStaticDocuments && scope === "security" && publication ? scopedRankingPagePath(basePath, scopeKey, 1) : basePath;
  const refreshHref = `${refreshBase}${scope === "security" ? `?scope=${encodeURIComponent(scopeKey)}` : ""}`;
  const rankValues = rows.flatMap(row => row.rank == null ? [] : [row.rank]);
  const firstRank = rankValues.length ? Math.min(...rankValues) : null;
  const lastRank = rankValues.length ? Math.max(...rankValues) : null;
  const offset = currentPage === 1 ? 0 : 20 + (currentPage - 2) * 100;
  const nextCount = Math.max(0, Math.min(100, totalCount - offset - rows.length));
  const entity = scope === "company" ? "기업" : "종목";
  const title = `${scope === "company" ? "기업 합산" : "종목별"} ${definition.title}`;
  const marketLabel = scopeKey === "krx-all" ? "코스피 · 코스닥 전체" : rankingMarketName(scopeKey);
  return (
    <>
    <div className="ranking-shell">
      <section className={`ranking-main ${styles.rankingMain}`} aria-labelledby="ranking-title">
        <header className={styles.pageHeader}>
          <div className={styles.tableToolbar}>
            <h1 id="ranking-title" tabIndex={-1}>{title}</h1>
            <div className={styles.headingContext}>
              <dl className={styles.basis}>
                <div><dt>시장</dt><dd>{marketLabel}</dd></div>
                <div><dt>기준일</dt><dd>{referenceDate && referenceDate !== "N/A"
                  ? <time dateTime={referenceDate}>{formatDate(referenceDate)}</time>
                  : formatDate(null)}</dd></div>
              </dl>
              {definition.sortHint && <p className={styles.sortHint}>{definition.sortHint}</p>}
            </div>
            {(isCurrent || marketCsv) && <div className={styles.download} id="ranking-download">
              {isCurrent && <CsvDownloadButton scope={scope} metric={metric} scopeKey={scopeKey} revision={revision}
                refreshHref={refreshHref} expectedDate={referenceDate} expectedTotalCount={totalCount} staticSource={staticCsvSource} />}
              {marketCsv && <MarketCsvDownload source={marketCsv} />}
            </div>}
          </div>
          <div className={styles.metricSection}>
            <MarketNav metric={metric} scope={scope} scopeKey={scopeKey} />
          </div>
        </header>
        {feedback ? <div className={styles.empty} role={feedback.alert ? "alert" : "status"} aria-busy={feedback.busy || undefined}><h2>{feedback.title}</h2>{feedback.description && <p>{feedback.description}</p>}{feedback.action}</div>
          : revisionChanged ? <div className={styles.empty} role="status"><h2>자료가 갱신되었습니다</h2><p>조회 중 순위 자료가 갱신되었습니다. 최신 결과에서 다시 확인해 주세요.</p><Link prefetch={false} className="inline-block mt-4 underline underline-offset-4" href={refreshHref}>최신 자료 보기</Link></div>
          : state === "unpublished" ? <div className={styles.empty} role="status"><h2>아직 공개된 순위가 없습니다</h2><p>다른 지표와 종목 정보는 계속 확인할 수 있습니다.</p></div>
          : rows.length ? <>
          <ServerTable rows={rows} metric={metric} scope={scope} />
          <footer className={styles.listFooter}>
            <p className={styles.listRange}>
              {firstRank != null && lastRank != null && (
                <strong>{firstRank.toLocaleString("ko-KR")}{firstRank !== lastRank && `–${lastRank.toLocaleString("ko-KR")}`}위</strong>
              )}
              <span>전체 {totalCount.toLocaleString("ko-KR")}개 {entity}</span>
            </p>
            <Pager basePath={basePath} currentPage={currentPage} totalPages={totalPages} totalCount={totalCount} nextCount={nextCount} query={query} scopeKey={scopeKey} />
          </footer>
        </> : <div className={styles.empty} role="status"><h2>이 기준에 해당하는 {entity}이 없습니다</h2><p>공개된 순위 대상은 0개입니다. 전체 순위 CSV는 열 이름만 포함합니다.</p></div>}
      </section>
      <aside className={`context-rail ${bottom.rail}`} aria-label="최근 본 종목">
        <RecentSecuritiesSidebar variant="ranking" />
      </aside>
    </div>
    <section className={bottom.dataBasis} aria-labelledby="ranking-basis-title">
      {scope === "company" && <p className={bottom.companyBasis}>
        {home && <picture className={bottom.podium}>
          <source type="image/webp" sizes="(max-width: 600px) 76px, 96px"
            srcSet={`${rankingImage.small} 320w, ${rankingImage.src} ${rankingImage.size}w`} />
          <Image src={rankingImage.src} alt={rankingImage.alt} width={rankingImage.size} height={rankingImage.size}
            unoptimized loading="lazy" />
        </picture>}
        시총은 보통주·우선주 합산. 종가·등락률·추이는 대표 보통주 기준.
      </p>}
      {home && marketCsv && marketCsv.rowCount > 0 && <p className={bottom.marketGuide}>
        <a href={marketCsv.url} download>시장 전체 CSV</a>를 엑셀에서 열면 전 종목의 주가와 거래량, 투자 지표 7개를 한 번에 볼 수 있습니다.
      </p>}
      <details className={bottom.publication}>
        <summary id="ranking-basis-title">조회 기준 · 자료 공개 정보<ChevronDown size={16} aria-hidden="true" /></summary>
        {scope === "security" && <p>{definition.description} 종가·등락률·추이는 해당 종목의 주가 기준입니다.</p>}
        {isCurrent && totalCount > 0 && <p className={bottom.rankKey}><strong>전체 순위 CSV</strong>에는 모든 페이지의 순위와 {scope === "company" ? "기업별 합산 시가총액, 대표 종목코드와 종가" : `종목코드, ${definition.label} 값과 종가`}가 담깁니다.</p>}
        {marketCsv && marketCsv.rowCount > 0 && <p className={bottom.rankKey}><strong>시장 전체 CSV</strong>는 전 종목의 시가·고가·저가·종가와 거래량, 시가총액·PER·PBR·EPS·BPS·배당수익률·주당배당금을 한 파일에 담습니다. 엑셀에서 각 지표의 관측일과 제공 상태, 종목 순위도 확인할 수 있습니다.</p>}
        <dl><div><dt>자료 갱신 번호</dt><dd>{publication?.revision ?? "미공개"}</dd></div><div><dt>공개 대상</dt><dd>{publication ? publication.scopeKey === "krx-all" ? "KRX 전체" : rankingMarketName(publication.scopeKey) : "미공개"}</dd></div><div><dt>지표 단위</dt><dd>{definition.unit}</dd></div></dl>
        <p className={bottom.rankKey}><strong>순위 변화</strong> 화살표와 숫자는 이전 순위에서 이동한 계단 수입니다. 주가 등락과 별개입니다.</p>
      </details>
    </section>
    {structuredData}
    </>
  );
}
