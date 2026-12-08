const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
require('../scripts/register-typescript.cjs');
const { mergeBusinessDay, planDailyPublication, publicationHeads, planDailyInventory, dailyListingPeriodsMatch } = require('../scripts/static-daily-input.cjs');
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

test('the next available business day may roll the calendar year, while corrections and skipped revisions require full', () => {
  assert.deepEqual(planDailyPublication({ previous, publications: publications('2027-01-04', 53n) }), { from: '2026-12-30', day: '2027-01-04' });
  const correction = planDailyPublication({ previous, publications: publications('2026-12-30', 53n) });
  assert.equal(correction.requiresFull, true);
  assert.equal(correction.reason, 'historical-or-same-day-correction');
  const missed = planDailyPublication({ previous, publications: publications('2027-01-04', 54n) });
  assert.equal(missed.requiresFull, true);
  assert.equal(missed.reason, 'publication-revision-gap');
});

test('frozen row merge keeps exact zeros, nulls and large values and rejects a mixed date response', () => {
  const old = [{ date: '2026-12-29', value: '9007199254740993' }, { date: '2026-12-30', value: '0' },
    { date: '2026-12-31', value: '999999999' }];
  const today = [{ date: '2027-01-04', value: null }];
  assert.deepEqual(mergeBusinessDay(old, today, '2026-12-30', '2027-01-04'), [...old.slice(0, 2), ...today]);
  assert.throws(() => mergeBusinessDay(old, today, '2026-12-30', '2027-01-05'), /unexpected business day/);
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
function inventory(fixture) {
  return planDailyInventory({ ...fixture, day,
    before: listedSecurityPeriods(fixture.securities, fixture.periods, from),
    after: listedSecurityPeriods(fixture.securities, fixture.periods, day) });
}

test('equal-sized listing and delisting transition keeps old identities and admits the new company', () => {
  const fixture = marketTransition();
  assert.deepEqual(inventory(fixture), { added: new Set(['first']), ended: new Map([['former', 'former-period']]) });
  const closed = fixture.periods[0], open = { ...closed, delistingDate: null };
  assert.equal(dailyListingPeriodsMatch([open], [closed], 'former-period', day), true);
  assert.equal(dailyListingPeriodsMatch([open], [closed], undefined, day), false);
  assert.equal(dailyListingPeriodsMatch([open], [{ ...closed, listingDate: '1995-05-03' }], 'former-period', day), false);
  assert.equal(dailyListingPeriodsMatch([open], [{ ...closed, delistingDate: from }], 'former-period', day), false);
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
