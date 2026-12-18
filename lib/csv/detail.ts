import { isBusinessDay } from "../business-analysis";
import { sourceValue, type DetailMetric } from "../detail-presentation";
import { companyMarketcapColumn, metricColumn } from "./metric";

type Row = Record<string, unknown>;
type HistoryInput = {
  metric: DetailMetric;
  companyPage?: boolean;
  sourceHistory: readonly Row[];
  prices: readonly Row[];
};

export function historyCsvColumns(metric: DetailMetric, companyPage = false) {
  return ["날짜", companyPage ? companyMarketcapColumn : metricColumn[metric],
    companyPage ? "대표 보통주 수정종가(원)" : "수정종가(원)"] as const;
}

function dated(row: Row): row is Row & { date: string } {
  return typeof row.date === "string" && isBusinessDay(row.date);
}

/** Prices have already been projected onto the adjusted basis by the detail data layer. */
export function historyCsvRows({ metric, companyPage, sourceHistory, prices }: HistoryInput) {
  const [, valueColumn, priceColumn] = historyCsvColumns(metric, companyPage);
  const closes = new Map(prices.filter(dated).map(row => [row.date, sourceValue(row.close)]));
  return sourceHistory.filter(dated).map(row => {
    // A partial sum must not be exported as a company total after the coverage columns are removed.
    const missing = companyPage ? row.partial === true
      : row[metric + "State"] != null && row[metric + "State"] !== "provided";
    return {
      날짜: row.date,
      [valueColumn]: missing ? null : sourceValue(row[companyPage ? "totalMarketcap" : metric]),
      [priceColumn]: closes.get(row.date) ?? null,
    };
  });
}

export function priceCsvRows(prices: readonly Row[]) {
  return prices.filter(dated).map(row => ({
    거래일: row.date, "수정시가(원)": sourceValue(row.open), "수정고가(원)": sourceValue(row.high),
    "수정저가(원)": sourceValue(row.low), "수정종가(원)": sourceValue(row.close), "거래량(주)": sourceValue(row.volume),
  }));
}
