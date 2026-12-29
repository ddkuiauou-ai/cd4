const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
require('../scripts/register-typescript.cjs');
const { replaceHistory, dailyRange, planDailyPublication, publicationHeads, planDailyInventory, dailyListingPeriodsMatch } = require('../scripts/static-daily-input.cjs');
const { listedSecurityPeriods } = require('../lib/data/listed-security-periods.ts');
const { encodePrivateHistory, readPrivateHistory } = require('../lib/static-build/private-history.ts');
const { gzipSync } = require('node:zlib');

const metrics = ['marketcap', 'per', 'pbr', 'eps', 'bps', 'div', 'dps'];
const keys = ['security_latest/krx-all', 'company_marketcap/krx-all', ...metrics.map(metric => 'security_rank/krx-all/' + metric)];
const publications = (asOf, revision) => keys.map(publicationKey => ({ publicationKey, asOf, revision, calculationId: 'pub-' + revision }));
const previous = { sample: { enabled: false }, sourcePublications: publicationHeads(publications('2026-12-30', 52n)) };

test('daily input requires a prior successful freeze and no-ops on a reread or incomplete publication', () => {
  assert.equal(planDailyPublication({ previous: null, publications: publications('2026-12-30', 52n) }).reason, 'missing-previous-full');
  assert.equal(planDailyPublication({ previous, publications: publications('2026-12-30', 52n) }).reason, 'same-publication');
  assert.deepEqual(planDailyPublication({ previous, publications: publications('2026-12-30', 52n), expectedDay: '2026-12-31' }),
    { unchanged: true, reason: 'publication-not-advanced', expectedDay: '2026-12-31', from: '2026-12-30' });
  assert.equal(planDailyPublication({ previous, publications: publications('2027-01-04', 53n).slice(0, -1) }).reason, 'publication-bundle-incomplete');
});

test('catch-up handles multiple trading days, skipped revisions and a year boundary', () => {
  const next = planDailyPublication({ previous, publications: publications('2027-01-04', 54n) });
  assert.deepEqual(next, { from: '2026-12-30', day: '2027-01-04', ranges: [{ from: '2026-12-31', to: '2027-01-04' }] });
  const changed = planDailyPublication({ previous, publications: publications('2026-12-30', 53n) });
  assert.deepEqual(changed.ranges, [{ from: '2026-12-30', to: '2026-12-30' }]);
  assert.equal(planDailyPublication({ previous, publications: publications('2026-12-29', 53n) }).reason, 'publication-regression');
  assert.equal(planDailyPublication({ previous, publications: publications('2027-01-04', 52n) }).reason, 'invalid-publication-revision');
  assert.equal(planDailyPublication({ previous, publications: publications('2027-01-04', 54n), expectedDay: '2027-01-03' }).reason,
    'publication-day-mismatch');
});

test('explicit repairs run even with identical headers, always keep the latest cutoff and skip the intervening months', () => {
  const plan = (request, day = '2026-12-30') => planDailyPublication({ previous,
    publications: publications(day, day === '2026-12-30' ? 52n : 54n), repair: dailyRange(request) });
  const past = { from: '2026-06-15', to: '2026-06-15' };
  assert.deepEqual(plan({ date: past.from }), { from: '2026-12-30', day: '2026-12-30', ranges: [past] });
  assert.deepEqual(plan({ from: past.from }).ranges, [{ from: past.from, to: '2026-12-30' }]);
  assert.deepEqual(plan(past, '2027-01-04').ranges, [past, { from: '2026-12-31', to: '2027-01-04' }]);
  assert.deepEqual(plan({ from: '2026-12-29', to: '2026-12-31' }, '2027-01-04').ranges,
    [{ from: '2026-12-29', to: '2027-01-04' }]);
  assert.deepEqual(plan({ date: '2027-01-04' }, '2027-01-04').ranges, [{ from: '2026-12-31', to: '2027-01-04' }]);
  for (const args of [{ date: '2026-02-29' }, { to: '2026-12-17' }, { date: '2027-01-01' },
    { date: '2026-12-01', from: '2026-11-01' }, { from: '2026-03-02', to: '2026-03-01' }, { date: '2026/03/05' }]) {
    assert.throws(() => plan(args));
  }
});

test('corrections replace rather than append, including withdrawn observations and exact values', () => {
  const old = [{ date: '2026-06-12', value: '9007199254740993' }, { date: '2026-06-15', value: '123' },
    { date: '2026-06-16', value: '456' }, { date: '2026-10-16', value: '0' }];
  const additions = [{ date: '2026-06-15', value: null }, { date: '2026-10-19', value: '-123.0' }];
  const ranges = [{ from: '2026-06-15', to: '2026-06-16' }, { from: '2026-10-17', to: '2026-10-19' }];
  const expected = [old[0], additions[0], old[3], additions[1]];
  assert.deepEqual(replaceHistory(old, additions, ranges, '2026-10-16'), { rows: expected, corrected: true });
  assert.deepEqual(replaceHistory(expected, additions, ranges, '2026-10-19'), { rows: expected, corrected: false });
  assert.deepEqual(replaceHistory(old, [], ranges, '2026-10-16'), { rows: [old[0], old[3]], corrected: true });
  assert.throws(() => replaceHistory(old, [old[3]], ranges), /Unexpected daily history date/);
});

test('gzip history sidecars restore exact stored rows in order across a calendar boundary', () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-private-history.'));
  const base = 'data/security-history/aabb-ccdd';
  try {
    fs.mkdirSync(path.join(scratch, 'data/security-history'), { recursive: true });
    const build = (part, content) => fs.writeFileSync(path.join(scratch, base + part + '.json.gz'),
      gzipSync(JSON.stringify(encodePrivateHistory(content))));
    const empty = { marketcaps: [], metrics: [], companyMarketcaps: [] };
    const older = { date: '2026-12-30', close: '9007199254740993.0123', volume: null };
    const latest = { date: '2027-01-04', close: '0', volume: '0' };
    build('.archive', { ...empty, prices: [older] });
    build('.current', { ...empty, prices: [latest] });
    assert.deepEqual(readPrivateHistory(scratch, { archive: { path: base + '.archive.json' }, current: { path: base + '.current.json' } }),
      { ...empty, prices: [older, latest] });
  } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
});

test('preindexed neighbors return the first tied row of each distinct surrounding rank', () => {
  const { rankNeighborsByValue } = require('../scripts/static-source-index.cjs');
  const ordered = [[1,'a'], [1,'b'], [3,'c'], [3,'d'], [6,'e']];
  const neighbors = rankNeighborsByValue(ordered, row => row[0]);
  assert.deepEqual(neighbors(3), [[1,'a'], [6,'e']]);
  assert.deepEqual(neighbors(1), [undefined, [3,'c']]);
  assert.deepEqual(neighbors(5), [[3,'c'], [6,'e']]);
});

const from = '2026-10-14', day = '2026-10-15';
function marketTransition() {
  const delisted = { securityId: 'former', companyId: 'existing-company', ticker: '005110', exchange: 'KOSPI',
    type: '보통주', delistingDate: day };
  const listing = { securityId: 'first', companyId: 'first-company', ticker: '179880', exchange: 'KOSDAQ',
    type: '보통주', delistingDate: null };
  const formerlyListed = { securityId: 'former', periodId: 'former-period', listingDate: '1995-05-02', delistingDate: day };
  const firstPeriod = { securityId: 'first', periodId: 'first-period', listingDate: day, delistingDate: null };
  return {
    securities: [delisted, listing], periods: [formerlyListed, firstPeriod],
    previousIdentities: new Map([['former', { ...delisted, delistingDate: null }]]),
    companyIds: new Set(['existing-company', 'first-company']), previousCompanyIds: new Set(['existing-company']),
  };
}
function inventory(fixture, dates = {}) {
  return planDailyInventory({ ...fixture, day, ...dates,
    before: listedSecurityPeriods(fixture.securities, fixture.periods, from),
    after: listedSecurityPeriods(fixture.securities, fixture.periods, day) });
}

test('equal-sized listing and delisting transition keeps old identities and admits the new company', () => {
  const fixture = marketTransition();
  assert.deepEqual(inventory(fixture), { refresh: new Set(['first']), ended: new Map([['former', 'former-period']]) });
  const closed = fixture.periods[0], open = { ...closed, delistingDate: null };
  assert.equal(dailyListingPeriodsMatch([open], [closed], 'former-period', day), true);
  assert.equal(dailyListingPeriodsMatch([open], [closed], undefined, day), false);
  assert.equal(dailyListingPeriodsMatch([open], [{ ...closed, listingDate: '1995-05-03' }], 'former-period', day), false);
  assert.equal(dailyListingPeriodsMatch([open], [{ ...closed, delistingDate: from }], 'former-period', day), false);
});

test('a first listing or delisting within the missing window need not be on the final day', () => {
  const fixture = marketTransition();
  assert.deepEqual(inventory(fixture, { from: '2026-10-13', day: '2026-10-16' }),
    { refresh: new Set(['first']), ended: new Map([['former', 'former-period']]) });
});

test('a market move or class change with a stable identity refreshes only the affected history', () => {
  for (const field of ['exchange', 'type', 'ticker']) {
    const fixture = marketTransition();
    const continuing = { ...fixture.securities[0], securityId: 'continuing', delistingDate: null };
    fixture.securities.push(continuing);
    fixture.periods.push({ ...fixture.periods[0], securityId: continuing.securityId, periodId: 'open', delistingDate: null });
    fixture.previousIdentities.set(continuing.securityId, { ...continuing });
    assert.deepEqual(inventory(fixture).refresh, new Set(['first']));
    continuing[field] = { exchange: 'KOSDAQ', type: '우선주', ticker: '000002' }[field];
    if (field === 'ticker') assert.equal(inventory(fixture), null);
    else assert.deepEqual(inventory(fixture).refresh, new Set(['first', 'continuing']));
  }
});

test('daily inventory sends relistings and unrelated identity or company changes to full', () => {
  const relisting = marketTransition();
  relisting.previousIdentities.set('first', relisting.securities[1]);
  relisting.previousCompanyIds.add('first-company');
  relisting.periods.push({ ...relisting.periods[1], periodId: 'old-period',
    listingDate: '2018-01-02', delistingDate: '2020-01-02' });
  assert.equal(inventory(relisting), null);

  const unrelatedCompany = marketTransition();
  unrelatedCompany.companyIds.add('unrelated');
  assert.equal(inventory(unrelatedCompany), null);

  const reassignment = marketTransition();
  reassignment.securities[0].companyId = 'first-company';
  assert.equal(inventory(reassignment), null);

  const missingIdentity = marketTransition();
  missingIdentity.previousIdentities.set('missing', { securityId: 'missing' });
  assert.equal(inventory(missingIdentity), null);

  const lateListing = marketTransition();
  lateListing.periods[1].listingDate = from;
  assert.equal(inventory(lateListing), null);
});
