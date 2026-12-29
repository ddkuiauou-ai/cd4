import { cache } from "react";
import { pageUrl } from "@/config/site";
import { companyPath, securityPath } from "./entity-paths";
import { getSecurityDetailSnapshot, getCompanyDetailSnapshot } from "@/lib/data/detail-snapshot";
import { compareBusinessValues, formatBusinessValue, formatMarketcapAmount, isBusinessDay } from "./business-analysis";
import { financialMetricProvided } from "./detail-metric-availability";
import { RANKING_METRICS, type RankingMetric } from "./ranking-view";

// Identical primitive arguments let generateMetadata and the page use one read-only
// snapshot per render. Never retain a publication or its histories across requests.
export const securityPage = cache(async (code: string, metric: RankingMetric, period?: string) => {
  const data = period ? await getSecurityDetailSnapshot(code, metric, undefined, undefined, period)
    : await getSecurityDetailSnapshot(code, metric);
  return data && { ...data, answer: securitySearchAnswer(data, metric) };
});

export const companyPage = cache(async (code: string) => {
  const data = await getCompanyDetailSnapshot(code);
  return data && { ...data, answer: companySearchAnswer(data) };
});

type Company = NonNullable<Awaited<ReturnType<typeof getCompanyDetailSnapshot>>>;
type Security = NonNullable<Awaited<ReturnType<typeof getSecurityDetailSnapshot>>>;
type Text = { title: string; description: string };
export type SearchObservation = { label: string; date: string; value: string; unit: string };
export type DetailSearchAnswer = { subjectId: string; metricPage: Text; overview?: Text; observations: SearchObservation[] };

const analysis = {
  per: "주가수익비율 분포와 주가·주당순이익 변화를 비교하세요.",
  pbr: "주가순자산비율 추이를 연말 주당순자산과 비교하세요.",
  eps: "주당순이익 변동 시점과 연도별 기록을 확인하세요.",
  bps: "연말 주당순자산과 성장률을 주가 추이와 비교하세요.",
  div: "배당수익률이 주가와 주당배당금에 따라 어떻게 변했는지 확인하세요.",
  dps: "주당배당금이 바뀐 시점과 연도별 배당수익률을 비교하세요.",
};

function observation(label: string, date: string | null | undefined, value: string | number | null | undefined, unit: string) {
  if (!date || !isBusinessDay(date) || value == null || compareBusinessValues(value, 0) == null) return null;
  return { label, date, value: String(value), unit };
}

function rankObservation(label: string, date: string, rank: number | null) {
  return rank != null && Number.isSafeInteger(rank) && rank > 0 ? observation(label + " 순위", date, rank, "위") : null;
}

function rankText(rank: SearchObservation | null, lowFirst = false) {
  return rank ? `(${lowFirst ? "낮은 순 " : ""}${formatBusinessValue(rank.value)}위)` : "";
}

export function companySearchAnswer({ company: c, history }: Company) {
  const name = c.companyKorName || c.companyName || "기업";
  const label = "기업 합산 시가총액";
  const day = c.publication?.asOf;
  const cap = c.state === "published" && c.publication?.scopeKey === "krx-all" && c.marketcapCompleteness === "complete"
    && day === c.totalMarketcapDate && compareBusinessValues(c.totalMarketcap, 0) !== -1
    ? observation(label, day, c.totalMarketcap, "원") : null;
  const rank = cap && c.rankingState === "included" ? rankObservation(label, cap.date, c.marketcapRank) : null;
  const answer = cap ? `${cap.date} ${name} ${label} ${formatMarketcapAmount(cap.value)}${rankText(rank)}.`
    : `${name}의 기업 합산 시가총액 제공 여부와 구성 종목을 확인하세요.`;
  const download = history.some(row => !row.partial && row.totalMarketcap != null && isBusinessDay(row.date))
    ? "전체 이력 CSV로 날짜별 합산 시총과 대표 보통주 수정종가를 엑셀에서 비교하세요." : "";
  const members = c.securities.map(s => s.korName || s.name).filter(Boolean);
  const securities = members.length && members.length <= 3 ? members.join("·") : "구성 종목";
  return {
    subjectId: pageUrl(companyPath(c, "marketcap")) + "#subject",
    overview: {
      title: `${name} 기업 개요`,
      description: answer + (members.length ? ` ${securities}의 시총과 종가를 비교표 CSV로 내려받고 종목별 주가·배당 지표를 확인하세요.`
        : ` ${name}의 기업 정보와 상장 이력을 확인하세요.`),
    },
    metricPage: {
      title: `${name} ${label}`,
      description: [answer, download, c.compositionComplete && cap ? "종목별 비중과 연도별 시총도 확인할 수 있습니다." : ""]
        .filter(Boolean).join(" "),
    },
    observations: [cap, rank].filter(item => item !== null),
  };
}

export function securitySearchAnswer({ security: s, ranking, history, priceHistory }: Security, metric: RankingMetric): DetailSearchAnswer {
  const { label, columnLabel, unit, sortHint } = RANKING_METRICS[metric];
  const name = s.korName || s.name || s.ticker || "종목";
  const code = [s.exchange, s.ticker].filter(Boolean).join(" ");
  const subject = code ? `${name}(${code})` : name;
  const prefix = s.ticker ? `${name}(${s.ticker})` : name;
  const subjectId = pageUrl(securityPath(s, "marketcap")) + "#subject";
  const cap = metric === "marketcap";
  const day = s.publication?.asOf;
  const published = !s.historicalPeriod && s.state === "published" && s.publication?.scopeKey === "krx-all";
  const fact = published && s[`${metric}State`] === "provided" && s[`${metric}Date`] === day
    && (!cap || compareBusinessValues(s[metric], 0) !== -1)
    ? observation(label, day, s[metric], unit) : null;
  const price = cap && published && s.priceState === "provided" && s.priceDate === day && compareBusinessValues(s.price, 0) !== -1
    ? observation("종가", day, s.price, "원") : null;
  // A current metric and the separate ranking can be published at different times.
  const rank = fact && ranking?.state === "published" && ranking.rankingState === "included"
    && ranking.publication?.scopeKey === "krx-all" && ranking.publication.asOf === day && ranking.rankDate === day
    && ranking.valueObservedAt === day && compareBusinessValues(ranking.value, fact.value) === 0
    ? rankObservation(label, fact.date, ranking.currentRank) : null;
  const hasHistory = history.some(entry => {
    const row = entry as Record<string, unknown>;
    return typeof row.date === "string" && isBusinessDay(row.date)
      && (metric === "marketcap" ? row.marketcap != null : financialMetricProvided(row, metric));
  });
  if (!cap && !hasHistory && !fact) return {
    subjectId,
    metricPage: {
      title: `${prefix} ${label} 제공 여부와 관련 지표`,
      description: `${subject}의 해당 상장 기간에는 공개된 ${columnLabel ?? label} 이력이 없습니다. 이 종목에서 조회할 수 있는 다른 지표를 확인하세요.`,
    }, observations: [],
  };

  const values = [];
  if (price) values.push(`종가 ${formatBusinessValue(price.value)}원`);
  if (fact) values.push(`${label} ${cap ? formatMarketcapAmount(fact.value) : formatBusinessValue(fact.value) + unit}${rankText(rank, !!sortHint)}`);
  const entity = cap && s.type ? `${subject} ${s.type}` : subject;
  const lead = values.length ? `${day} ${entity} ${values.join(", ")}. ` : `${entity} `;
  let body: string;
  if (cap) {
    const prices = priceHistory.some(row => row.close != null && isBusinessDay(row.date));
    const files = [prices && "일별 수정주가·거래량 CSV", hasHistory && "시가총액 이력 CSV"].filter(Boolean);
    body = files.length ? `${files.join("와 ")}를 전체 기간으로 내려받아 엑셀에서 비교하세요.`
      : "주가·시가총액 제공 여부와 관련 종목을 확인하세요.";
  } else {
    body = (hasHistory ? `${label} 전체 이력과 수정종가를 CSV로 받아 엑셀에서 열 수 있습니다. ` : "") + analysis[metric];
  }
  return {
    subjectId,
    metricPage: { title: `${prefix} ${cap ? "주가·시가총액 추이와 거래량" : label + " 추이와 연도별 기록"}`, description: lead + body },
    observations: [fact, rank, price].filter(item => item !== null),
  };
}
