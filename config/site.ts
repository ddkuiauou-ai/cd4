import { siteOrigin } from "./site-origin.cjs";

export const siteConfig = {
  name: "천하제일 단타대회",
  description: "코스피·코스닥 주식의 시가총액, PER, PBR, EPS, BPS와 배당 순위를 한눈에 비교하세요. 기준일의 전 종목 주가와 투자 지표를 엑셀에서 열 수 있는 CSV 한 파일로 내려받을 수 있습니다.",
  url: siteOrigin,
  ogImage: {
    url: `${siteOrigin}/opengraph-image.png`,
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "천하제일 단타대회 경기장에서 마주 선 붉은 도복의 황소와 푸른 도복의 곰",
  },
};

// The square illustration belongs to the ranking homepage. Link previews use the wide match scene.
export const rankingImage = {
  src: "/stock-ranking-podium.webp",
  small: "/stock-ranking-podium-320.webp",
  size: 1200,
  alt: "천하제일 단타대회 시상대에서 황소와 곰 사이 1위 자리에 오른 빨간 별 구슬",
};

export type SiteConfig = typeof siteConfig;

export const dashboardLabel = "대회장";

/** Document routes use a trailing slash. File URLs, such as CSV downloads, do not. */
export function pageUrl(path: string) {
  const url = new URL(path, siteConfig.url);
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url.href;
}
