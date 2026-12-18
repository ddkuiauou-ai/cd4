import {
  addBusinessValues,
  businessRatio,
  compareBusinessValues,
  isBusinessDay,
  type BusinessValue,
} from "@/lib/business-analysis";

type Quote = Record<string, unknown>;
export type PriceRange = { from: number; to: number };
export const candleIntervals = { day: "일", week: "주", month: "월", year: "연" } as const;
export type CandleInterval = keyof typeof candleIntervals;

export interface CandleHistory {
  /** One selected listing only. All OHLC fields share the same adjustment basis. */
  rows: readonly Quote[];
  start?: string;
  end?: string;
  selectedDate?: string;
  onSelectDate?: (day: string) => void;
  metricAt?: (day: string) => string;
  periodLabel?: string;
}

export interface AveragePoint {
  time: string;
  average5: BusinessValue;
  average10: BusinessValue;
}

export interface CandleDay extends AveragePoint {
  firstDate?: string;
  lastDate?: string;
  highDate?: string;
  lowDate?: string;
  open: BusinessValue;
  high: BusinessValue;
  low: BusinessValue;
  close: BusinessValue;
  volume: BusinessValue;
  complete: boolean;
}

function readValue(raw: unknown, zeroAllowed = false): BusinessValue {
  if (typeof raw !== "number" && typeof raw !== "string") return null;
  if (typeof raw === "string" && !/^[+]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) && (n > 0 || (zeroAllowed && n === 0)) ? raw : null;
}

// Do not cross a missing observation. A missing open with a real close, however,
// is still a valid observation for both moving averages.
function movingAverage(days: CandleDay[], length: number): BusinessValue {
  if (days.length < length) return null;
  let sum = 0;
  for (let i = days.length - length; i < days.length; i++) {
    const value = days[i].close;
    if (value == null) return null;
    const n = Number(value);
    if (!Number.isSafeInteger(n) || !Number.isSafeInteger(sum + n) || (typeof value === "string" && !/^\d+$/.test(value))) {
      const sample = days.slice(-length).map(day => day.close);
      return sample.includes(null) ? null : businessRatio(addBusinessValues(sample), length, 4);
    }
    sum += n;
  }
  return sum / length;
}

export function prepareCandleHistory(
  rows: readonly Quote[],
  supplied?: readonly AveragePoint[]
) {
  const byDate = new Map<string, Quote>();
  for (const row of rows) {
    if (typeof row.date === "string" && isBusinessDay(row.date)) byDate.set(row.date, row);
  }

  const averages = new Map(supplied?.map(point => [point.time, point]));
  const days: CandleDay[] = [];
  const index = new Map<string, number>();
  let hasCandles = false;
  let hasVolume = false;
  let hasPrices = false;
  for (const time of [...byDate.keys()].sort()) {
    const row = byDate.get(time)!;
    const close = readValue(row.close);
    const volume = readValue(row.volume, true);
    const open = readValue(row.open);
    const high = readValue(row.high);
    const low = readValue(row.low);
    const complete = close != null && open != null && high != null && low != null
      && !greater(open, high) && !greater(close, high)
      && !greater(low, open) && !greater(low, close);
    if (!row.warmupOnly) {
      index.set(time, index.size);
      hasCandles ||= complete;
      hasPrices ||= close != null;
      hasVolume ||= volume != null;
    }
    const day: CandleDay = {
      time, complete, close, volume,
      open: complete ? open : null,
      high: complete ? high : null,
      low: complete ? low : null,
      average5: null, average10: null,
    };
    days.push(day);
    const provided = averages.get(time);
    day.average5 = provided ? readValue(provided.average5) : movingAverage(days, 5);
    day.average10 = provided ? readValue(provided.average10) : movingAverage(days, 10);
  }
  return { days: days.filter(day => index.has(day.time)), index, hasCandles, hasPrices, hasVolume, interval: "day" as CandleInterval };
}

export type CandleData = ReturnType<typeof prepareCandleHistory>;

function bucket(time: string, interval: CandleInterval) {
  if (interval === "year") return time.slice(0, 4);
  if (interval === "month") return time.slice(0, 7);
  // ISO date strings are trading dates in Seoul. UTC midnight arithmetic
  // keeps Monday-to-Sunday weeks intact across a change of year or time zone.
  return Math.floor((Date.parse(time) / 86_400_000 + 3) / 7);
}

export function groupCandleHistory(daily: CandleData, interval: CandleInterval): CandleData {
  if (interval === "day") return daily;
  const days: CandleDay[] = [];
  const index = new Map<string, number>();
  let start = 0;
  while (start < daily.days.length) {
    const key = bucket(daily.days[start].time, interval);
    let end = start + 1;
    while (end < daily.days.length && bucket(daily.days[end].time, interval) === key) end++;
    const rows = daily.days.slice(start, end);
    start = end;
    for (const row of rows) index.set(row.time, days.length);
    const observed = rows.filter(day => day.close != null);
    const first = observed[0], last = observed.at(-1);
    const firstDate = rows[0].time, lastDate = rows.at(-1)!.time;
    // Halted dates may have zero volume and no quote. A traded day lacking
    // OHLC must not silently disappear from a period high or low.
    const complete = observed.length > 0 && rows.every(day => day.complete ||
      (day.close == null && day.volume != null && Number(day.volume) === 0));
    const high = complete ? observed.reduce((a, b) => greater(a.high, b.high) ? a : b) : null;
    const low = complete ? observed.reduce((a, b) => greater(b.low, a.low) ? a : b) : null;
    const group: CandleDay = {
      time: last?.time ?? lastDate, firstDate, lastDate, complete,
      open: complete ? first.open : null, close: last?.close ?? null,
      high: high?.high ?? null, highDate: high?.time, low: low?.low ?? null, lowDate: low?.time,
      volume: rows.some(row => row.volume == null) ? null : addBusinessValues(rows.map(row => row.volume)),
      average5: null, average10: null,
    };
    days.push(group);
    group.average5 = movingAverage(days, 5);
    group.average10 = movingAverage(days, 10);
  }
  return {
    days, index, interval, hasPrices: daily.hasPrices,
    hasCandles: days.some(day => day.complete), hasVolume: days.some(day => day.volume != null),
  };
}

export function analysisBounds(days: CandleDay[], start?: string, end?: string): PriceRange | null {
  const from = start ? days.findIndex(day => day.time >= start) : 0;
  const to = end ? days.findLastIndex(day => day.time <= end) : days.length - 1;
  return from < 0 || to < from ? null : { from, to };
}

export function visibleDays(bounds: PriceRange, size: number): PriceRange {
  return {
    from: Math.max(0, Math.ceil(bounds.from - 0.001)),
    to: Math.min(size - 1, Math.floor(bounds.to + 0.001)),
  };
}

export function centerDay(bounds: PriceRange, day: number, size: number): PriceRange {
  if (day < 0 || day >= size || (day >= bounds.from && day <= bounds.to)) return bounds;
  const span = Math.min(size - 1, bounds.to - bounds.from);
  const from = Math.min(size - 1 - span, Math.max(0, Math.round(day - span / 2)));
  return { from, to: from + span };
}

function greater(a: BusinessValue, b: BusinessValue) {
  if (Number(a) !== Number(b)) return Number(a) > Number(b);
  return a !== b && compareBusinessValues(a, b) === 1;
}

export type PriceMark = {
  index: number;
  date: string;
  value: BusinessValue;
  label: string;
};

export function priceMarks(days: CandleDay[], bounds: PriceRange) {
  let high = -1, low = -1, last = -1, count = 0, partial = 0;
  let maxClose = -1, minClose = -1;
  for (let i = bounds.from; i <= bounds.to; i++) {
    const day = days[i];
    if (!day || day.close == null) continue;
    last = i;
    count++;
    if (!day.complete) {
      partial++;
      if (maxClose === -1 || !greater(days[maxClose].close, day.close)) maxClose = i;
      if (minClose === -1 || !greater(day.close, days[minClose].close)) minClose = i;
      continue;
    }
    if (high === -1 || !greater(days[high].high, day.high)) high = i;
    if (low === -1 || !greater(day.low, days[low].low)) low = i;
  }
  const point = (i: number, value: BusinessValue, label: string, date = days[i].time): PriceMark =>
    ({ index: i, date, value, label });
  const marks = last === -1 ? [] : [
    low === -1 ? point(minClose, days[minClose].close, "최저 종가") : point(low, days[low].low, "최저", days[low].lowDate),
    high === -1 ? point(maxClose, days[maxClose].close, "최고 종가") : point(high, days[high].high, "최고", days[high].highDate),
    point(last, days[last].close, last === days.length - 1 ? "최근" : "구간 끝"),
  ];
  return { count, partial, marks };
}
