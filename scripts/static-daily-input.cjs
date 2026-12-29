const fs = require('node:fs');
const path = require('node:path');
const { businessDate } = require('../lib/data/dto.ts');

const securityKey = 'security_latest/krx-all';
const companyKey = 'company_marketcap/krx-all';

function publicationHeads(publications) {
  return Object.fromEntries(publications.map(row => [row.publicationKey, {
    asOf: businessDate(row.asOf), revision: String(row.revision), calculationId: row.calculationId, ruleRef: row.ruleRef,
  }]));
}

function dailyRange({ date, from, to }) {
  if (date === undefined && from === undefined && to === undefined) return undefined;
  if (date !== undefined && (from !== undefined || to !== undefined)) throw new Error('Use --date or --from [--to]');
  const start = date ?? from, end = date ?? to;
  for (const value of end === undefined ? [start] : [start, end]) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || businessDate(value) !== value) {
      throw new Error('Expected a valid business date YYYY-MM-DD');
    }
  }
  if (end && end < start) throw new Error('Daily range ends before it starts');
  return { from: start, to: end };
}

// Read the requested correction and any unpublished tail, never the months between them.
function historyRanges(previous, latest, repair) {
  if (repair && (repair.from > latest || repair.to > latest)) throw new Error('Daily range exceeds the latest publication');
  const ranges = repair ? [{ from: repair.from, to: repair.to ?? latest }] : [];
  if (previous < latest) {
    const next = new Date(previous + 'T00:00:00Z');
    next.setUTCDate(next.getUTCDate() + 1);
    const from = next.toISOString().slice(0, 10);
    if (repair && ranges[0].to >= previous) return [{ from: repair.from < from ? repair.from : from, to: latest }];
    ranges.push({ from, to: latest });
  }
  return ranges.length ? ranges : [{ from: latest, to: latest }];
}

function planDailyPublication({ previous, publications, expectedDay, repair }) {
  const heads = publicationHeads(publications);
  const current = heads[securityKey];
  const old = previous?.sourcePublications?.[securityKey];
  if (!previous || previous.sample?.enabled || !old?.asOf) return { requiresFull: true, reason: 'missing-previous-full' };
  if (!current) return { unchanged: true, reason: 'publication-missing' };
  const equal = Object.entries(heads).every(([key, value]) => {
    const prior = previous.sourcePublications?.[key];
    return value.asOf === prior?.asOf && value.revision === prior.revision
      && (!prior.calculationId || value.calculationId === prior.calculationId);
  }) && Object.keys(heads).length === Object.keys(previous.sourcePublications ?? {}).length;
  if (equal && !repair) {
    if (expectedDay && current.asOf < expectedDay) return { unchanged: true, reason: 'publication-not-advanced', expectedDay, from: old.asOf };
    if (!expectedDay || expectedDay === current.asOf) return { unchanged: true, reason: 'same-publication', day: current.asOf };
  }
  if (expectedDay && expectedDay !== current.asOf) {
    return { requiresFull: true, reason: 'publication-day-mismatch', expectedDay, day: current.asOf };
  }
  if (current.asOf < old.asOf) return { requiresFull: true, reason: 'publication-regression', day: current.asOf };
  for (const key of [companyKey, ...['marketcap', 'per', 'pbr', 'eps', 'bps', 'div', 'dps'].map(metric => 'security_rank/krx-all/' + metric)]) {
    const value = heads[key];
    if (!value || value.asOf !== current.asOf) return { unchanged: true, reason: 'publication-bundle-incomplete', day: current.asOf, key };
  }
  for (const key of Object.keys(previous.sourcePublications ?? {})) {
    if (!heads[key]) return { requiresFull: true, reason: 'publication-removed', key, day: current.asOf };
  }
  for (const [key, value] of Object.entries(heads)) {
    if (value.asOf !== current.asOf) {
      return { requiresFull: true, reason: 'mixed-publication-days', key, day: current.asOf };
    }
    const prior = previous.sourcePublications?.[key];
    if (!prior || BigInt(value.revision) < BigInt(prior.revision)
      || (value.revision === prior.revision && (value.asOf !== prior.asOf || prior.calculationId && prior.calculationId !== value.calculationId))) {
      return { requiresFull: true, reason: 'invalid-publication-revision', day: current.asOf, key };
    }
    if (prior.ruleRef && value.ruleRef !== prior.ruleRef) return { requiresFull: true, reason: 'publication-rule-changed', key, day: current.asOf };
  }
  return { from: old.asOf, day: current.asOf, ranges: historyRanges(old.asOf, current.asOf, repair) };
}

function readPreviousManifest(directory) {
  if (!directory) return null;
  try { return JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

// Both inputs are date ordered. A missing row within a refreshed window removes its old value.
function replaceHistory(old, additions, ranges, previousDay) {
  let corrected = false;
  const merged = [];
  let i = 0, j = 0;
  for (const { from, to } of ranges) {
    while (i < old.length && old[i].date < from) merged.push(old[i++]);
    const priorStart = i, newStart = j;
    while (i < old.length && old[i].date <= to) i++;
    while (j < additions.length && additions[j].date <= to) {
      if (additions[j].date < from || (j && additions[j].date < additions[j - 1].date)) throw new Error('Unexpected daily history date');
      merged.push(additions[j++]);
    }
    if (from <= previousDay) {
      const prior = old.slice(priorStart, i);
      const updated = additions.slice(newStart, j).filter(row => row.date <= previousDay);
      if (JSON.stringify(prior) !== JSON.stringify(updated)) corrected = true;
    }
  }
  if (j !== additions.length) throw new Error('Unexpected daily history date');
  while (i < old.length) merged.push(old[i++]);
  return { rows: merged, corrected };
}

function planDailyInventory({ securities, companyIds, periods, previousIdentities, previousCompanyIds, before, after, from, day }) {
  const advanced = date => from ? date > from && date <= day : date === day;
  const periodsBySecurity = Map.groupBy(periods, period => period.securityId);
  const refresh = new Set(), ended = new Map(), listingCompanies = new Set();
  let added = 0;
  for (const row of securities) {
    const id = row.securityId, prior = previousIdentities.get(id);
    const wasListed = before.has(id), isListed = after.has(id);
    const beforePeriod = before.get(id), afterPeriod = after.get(id);
    const firstListing = !wasListed && isListed && advanced(afterPeriod?.listingDate)
      && afterPeriod.delistingDate === null && periodsBySecurity.get(id)?.length === 1;
    if (!prior) {
      if (!firstListing) return null;
      added++;
      refresh.add(id);
      if (row.companyId) listingCompanies.add(row.companyId);
      continue;
    }
    const endedInRange = wasListed && !isListed && advanced(beforePeriod?.delistingDate);
    if (endedInRange) ended.set(id, beforePeriod.periodId);
    if (wasListed !== isListed && !endedInRange && !firstListing) return null;
    if (wasListed && isListed && beforePeriod?.periodId !== afterPeriod?.periodId) return null;
    const delistingDate = businessDate(row.delistingDate);
    // Stable ID, ticker and company allow a market move or class correction.
    // Re-read the affected history, including any rows from its previous market.
    if (prior.exchange !== row.exchange || prior.type !== row.type || firstListing) refresh.add(id);
    if (prior.ticker !== row.ticker || prior.companyId !== row.companyId
      || (prior.delistingDate !== delistingDate
        && !(endedInRange && prior.delistingDate === null && delistingDate === beforePeriod.delistingDate))) return null;
  }
  if (securities.length !== previousIdentities.size + added
    || [...previousCompanyIds].some(id => !companyIds.has(id))
    || [...companyIds].some(id => !previousCompanyIds.has(id) && !listingCompanies.has(id))) return null;
  return { refresh, ended };
}

function dailyListingPeriodsMatch(previous, current, endedPeriod, day) {
  if (previous.length !== current.length) return false;
  return previous.every((prior, index) => {
    const next = current[index];
    return prior.periodId === next.periodId && prior.listingDate === next.listingDate
      && (prior.delistingDate === next.delistingDate
        || (prior.periodId === endedPeriod && prior.delistingDate === null && next.delistingDate === day));
  });
}

module.exports = { planDailyPublication, publicationHeads, readPreviousManifest, dailyRange, replaceHistory,
  planDailyInventory, dailyListingPeriodsMatch };
