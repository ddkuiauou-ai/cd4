import { businessPercentageOf, businessRatio, compareBusinessValues, subtractBusinessValues } from './business-analysis';
import { pairedMetric } from './static-detail-contract';
import { detailObservations, earlierDate, type DetailMetric, type DetailObservation } from './detail-presentation';

export const horizons = [
  ['1Y', '1년'], ['3Y', '3년'], ['5Y', '5년'], ['10Y', '10년'], ['20Y', '20년'], ['all', '전체'],
] as const;

export function periodStart(end: string, period: string) {
  if (!end || period === 'all') return undefined;
  return earlierDate(end, period === '3M' ? 3 : 12 * parseInt(period, 10));
}

// Only collapse the presets if every linked series fits the shortest window.
// A legacy 3M link can still exclude older observations.
export function isShortHistory(end: string, period: string, ...starts: unknown[]) {
  const first = starts.filter((date): date is string => typeof date === 'string' && !!date).sort()[0];
  const cutoff = periodStart(end, period === '3M' ? '3M' : '1Y');
  return Boolean(first && cutoff && first > cutoff && first <= end);
}

type Row = DetailObservation;
type UnitEvent = { day: string; factor: number; adjusted?: boolean; field?: DetailMetric };


function convert(value: Row['value'], factor: number) {
  if (value == null) return null;
  if (factor < 0) return businessPercentageOf(value, -factor * 100);
  const negative = Number(value) < 0;
  const magnitude = negative ? subtractBusinessValues(0, value) : value;
  const result = businessRatio(magnitude, factor, 6);
  return negative ? subtractBusinessValues(0, result) : result;
}

// Compare the observations straddling each change in their original units.
// A missing or ambiguous basis breaks the comparison chain. Never rewrite a published observation.
function comparable(rows: Row[], field: DetailMetric, events: UnitEvent[]) {
  if (!events.length || !['bps', 'eps', 'dps'].includes(field)) return rows;
  for (const event of events) {
    const i = rows.findIndex(row => row.date === event.day);
    const before = rows[i - 1], after = rows[i];
    const expected = convert(before?.value, event.factor);
    event.field = field;
    event.adjusted = expected != null && after?.value != null && Number(after.value) !== 0
      && Math.abs(Number(after.value) - Number(expected)) <= Math.min(1, Math.abs(Number(expected)) * .01)
      && (!before.state || before.state === 'provided') && (!after.state || after.state === 'provided');
  }
  return rows.map(row => {
    let value = row.value;
    for (const event of events) {
      if (row.date < event.day) value = event.adjusted ? convert(value, event.factor) : null;
    }
    return value === row.value ? row : { ...row, value };
  });
}

export function comparisonHistory(metric: DetailMetric, history: Row[], source: Record<string, unknown>[], units?: Record<string, number>) {
  const events: UnitEvent[] = Object.entries(units ?? {})
    .filter(([day]) => history.length && day > history[0].date && day <= history[history.length - 1].date)
    .sort(([a], [b]) => a.localeCompare(b)).map(([day, factor]) => ({ day, factor }));
  const pair = metric === 'marketcap' ? null : pairedMetric[metric];
  const companion = pair ? comparable(detailObservations(source, pair), pair, events) : [];
  const raw = comparable(history, metric, events);
  const rows = raw.map(row => metric === 'per' && Number(row.value) <= 0 && row.value != null
    ? { ...row, value: null } : row);
  return { rows, raw, companion, events };
}

export function observed(rows: Row[]) {
  return rows.filter(row => row.value != null && Number.isFinite(Number(row.value))
    && !row.partial && (!row.state || row.state === 'provided'));
}

export function quantiles(rows: Row[]) {
  const sorted = observed(rows).map(row => Number(row.value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const percentile = (p: number) => {
    const index = (sorted.length - 1) * p, i = Math.floor(index);
    return sorted[i] + (sorted[Math.ceil(index)] - sorted[i]) * (index - i);
  };
  return { low: sorted[0], q1: percentile(.25), median: percentile(.5), q3: percentile(.75), high: sorted[sorted.length - 1], n: sorted.length };
}

export function valueRuns(rows: Row[]) {
  const runs: { first: Row; last: Row; prior?: Row; count: number }[] = [];
  let prior: Row | undefined;
  for (const row of rows) {
    if (row.value == null || row.state && row.state !== 'provided') {
      prior = undefined;
      continue;
    }
    if (prior && compareBusinessValues(prior.value, row.value) === 0) {
      const run = runs[runs.length - 1];
      run.count++;
      run.last = row;
    } else runs.push({ first: row, last: row, prior, count: 1 });
    prior = row;
  }
  return runs;
}


// Non-overlapping attempts. Establish the reference from the previous 3 years
// of observations only, then require a complete 60-observation follow-up.
export function medianRevisits(rows: Row[], baseline = 750, horizon = 60) {
  let attempts = 0, hits = 0;
  const values = rows.map(row => row.value == null || row.partial || row.state && row.state !== 'provided' ? NaN : Number(row.value));
  let run = 0, next = 0;
  for (let i = 0; i + horizon < rows.length; i++) {
    if (!Number.isFinite(values[i])) { run = 0; continue; }
    run++;
    if (run <= baseline || i < next) continue;
    const past = values.slice(i - baseline, i).sort((a,b) => a - b);
    const median = (past[Math.floor((baseline - 1) / 2)] + past[Math.floor(baseline / 2)]) / 2;
    const high = values[i] > past[Math.floor(.75 * (baseline - 1))];
    if (!high && values[i] >= past[Math.floor(.25 * (baseline - 1))]) continue;
    const future = values.slice(i + 1, i + 1 + horizon);
    if (!future.every(Number.isFinite)) continue;
    attempts++;
    if (future.some(value => high ? value <= median : value >= median)) hits++;
    next = i + horizon + 1;
  }
  return { attempts, hits };
}
