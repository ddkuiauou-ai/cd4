import { historyCsvColumns, type CsvCoverage } from "./csv/detail";
import { DETAIL_METRICS, type DetailMetric } from "./detail-presentation";
import { dataset } from "./structured-data";
import { pageUrl } from "@/config/site";
import type { DetailSearchAnswer } from "./detail-search";

/** A dated observation belongs to the visible entity, not to the publisher or the entire series. */
export function detailWebPage({ answer, path, name, basic, links, datasets, sections }: {
  answer: DetailSearchAnswer; path: string; name: string; basic: boolean; links: string[];
  datasets: ReturnType<typeof detailDatasets>; sections: { id: string; label: string }[];
}) {
  const url = pageUrl(path);
  const text = basic && answer.overview ? answer.overview : answer.metricPage;
  const subject = { "@type": answer.overview ? "Organization" : "Thing", name, "@id": answer.subjectId };
  const facts = answer.observations.map(fact => ({
    "@type": "Observation", name: name + " " + fact.label,
    observationAbout: { "@id": subject["@id"] }, observationDate: fact.date,
    measuredProperty: { "@type": "Property", name: fact.label },
    value: fact.value, unitText: fact.unit,
  }));
  return {
    "@context": "https://schema.org", "@type": "WebPage", "@id": url + "#webpage",
    url, name: text.title, description: text.description, inLanguage: "ko-KR",
    isPartOf: { "@id": pageUrl("/") + "#website" }, breadcrumb: { "@id": url + "#breadcrumb" },
    about: subject, mainEntity: facts[0], mentions: facts.length > 1 ? facts.slice(1) : undefined,
    hasPart: [
      ...datasets.map(entry => ({ "@id": entry["@id"] })),
      ...sections.map(section => ({ "@type": "WebPageElement", name: section.label, url: url + "#" + section.id })),
    ],
    relatedLink: [...new Set(links.map(link => pageUrl(link.split("?")[0])))].filter(link => link !== url),
  };
}

function coverage({ start, end }: CsvCoverage) {
  return start === end ? start : `${start}/${end}`;
}

// The company page also shows the common stock's prices. Its price file belongs
// to the individual security page, so we describe it only there.
export function detailDatasets({ path, name, companyPage, ticker, metric, historyCsv, priceCsv }: {
  path: string; name: string; companyPage: boolean; ticker?: string | null; metric: DetailMetric;
  historyCsv?: CsvCoverage; priceCsv?: CsvCoverage;
}) {
  const subject = !companyPage && ticker ? `${name}(${ticker})` : name;
  const result = [];
  if (historyCsv) {
    const info = DETAIL_METRICS[metric];
    const label = companyPage ? "기업 합산 시가총액" : info.label === info.name ? info.name : `${info.name}(${info.label})`;
    const close = companyPage ? "대표 보통주 수정종가" : "수정종가";
    result.push(dataset({
      path, id: "history-download", name: `${subject} ${label} 이력`,
      description: `${subject}의 날짜별 ${label} 공개값과 같은 날의 ${close}를 담은 CSV입니다. 차트 기간과 관계없이 전체 ${historyCsv.count.toLocaleString("ko-KR")}행을 내려받을 수 있습니다. ${companyPage ? "부분 합계와 " : ""}미제공 값은 빈칸입니다.`,
      temporalCoverage: coverage(historyCsv), variableMeasured: historyCsvColumns(metric, companyPage),
    }));
  }
  if (!companyPage && metric === "marketcap" && priceCsv) {
    result.push(dataset({
      path, id: "price-history", name: `${subject} 일별 수정주가와 거래량`,
      description: `${subject}의 상장 기간에 기록된 거래일별 수정시가·수정고가·수정저가·수정종가와 거래량입니다. 주가 CSV로 전체 ${priceCsv.count.toLocaleString("ko-KR")}행을 내려받을 수 있습니다.`,
      temporalCoverage: coverage(priceCsv),
      variableMeasured: ["수정시가(원)", "수정고가(원)", "수정저가(원)", "수정종가(원)", "거래량(주)"],
    }));
  }
  return result;
}
