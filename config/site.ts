import { siteOrigin } from "./site-origin.cjs";

export const siteConfig = {
  name: "천하제일 단타대회",
  description: "코스피·코스닥 주식의 시가총액, PER, PBR, EPS, BPS, 배당수익률, 주당배당금 순위를 비교하세요. 기업과 종목별로 지표의 변화를 살펴보고 전체 순위와 이력을 CSV로 내려받을 수 있습니다.",
  url: siteOrigin,
  ogImage: `${siteOrigin}/opengraph-image.png`,
};

export type SiteConfig = typeof siteConfig;

export const dashboardLabel = "대회장";

/** The two company tabs can change the URL without a new server render. */
export function companyPageText(name: string, routeCode: string | null | undefined, basic: boolean) {
  const company = routeCode ? `${name}(${routeCode.replace(".", " ")})` : name;
  return {
    title: `${name} ${basic ? "기업 개요" : "기업 합산 시가총액"}`,
    description: basic
      ? `${company}의 기업 정보와 구성 종목을 확인하세요. 종목별 시가총액, 주가, PER·PBR과 배당 지표를 비교할 수 있습니다.`
      : `${company}의 기업 합산 시가총액과 순위를 확인하고 구성 종목별 비중과 연도별 시총, 대표 보통주 주가를 비교하세요.`,
  };
}
