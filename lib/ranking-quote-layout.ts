import { businessChartSegments, formatBusinessValue } from "./business-analysis";
import type { RankingPrice, RankingRow } from "./ranking-view";

// The decimal helper emits two fractional digits. Keep its full six-digit price
// resolution in the viewBox and convert only display coordinates to percentages.
const scale = 10_000;

function position(pair: string) {
  const [x, y] = pair.split(",").map(Number);
  return { left: x / scale * 100, top: y / scale * 100 };
}

export function layoutRankingQuote(prices: readonly RankingPrice[]) {
  const observations = prices.flatMap(price => price.date ? [{ date: price.date, value: price.close }] : []);
  const segments = businessChartSegments(observations, scale, scale);
  const last = segments.at(-1);
  const hasEndpoint = formatBusinessValue(observations.at(-1)?.value) !== "—";
  return {
    viewBox: `0 0 ${scale} ${scale}`,
    segments,
    isolated: segments.filter(segment => !segment.includes(" ")).map(position),
    endpoint: hasEndpoint && last ? position(last.slice(last.lastIndexOf(" ") + 1)) : null,
  };
}

// The initial static table only needs display coordinates in its client props.
// Keep the full observations in the ranking snapshot for data consumers.
export function prepareRankingTableRow({ prices, ...row }: RankingRow) {
  return { ...row, trend: layoutRankingQuote(prices) };
}

export type RankingTableRow = RankingRow | ReturnType<typeof prepareRankingTableRow>;
