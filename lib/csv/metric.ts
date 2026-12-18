import type { RankingDownloadMetric } from "../ranking-download";

/** Share the data column between rankings, the history preview and the actual file. */
export const metricColumn = {
  marketcap: "시가총액(원)", per: "PER(배)", pbr: "PBR(배)", eps: "EPS(원)",
  bps: "BPS(원)", div: "배당수익률(%)", dps: "주당배당금(원)",
} as const satisfies Record<RankingDownloadMetric, string>;

export const companyMarketcapColumn = "기업 합산 시가총액(원)";
