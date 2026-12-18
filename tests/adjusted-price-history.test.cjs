const assert = require("node:assert/strict");
const test = require("node:test");
const { drizzle } = require("drizzle-orm/pg-proxy");
const { loadModules } = require("./helpers/business-data.cjs");

const history = loadModules(null)("lib/data/history.ts");
const range = { exchange: "KOSPI", ticker: "005930", start: "2018-04-27", end: "2018-05-04" };

test("adjusted reads use the published columns or the last observation at the inclusive microsecond cutoff", async () => {
  const calls = [];
  const tx = drizzle(async (query, params) => {
    calls.push({ query, params });
    return { rows: [] };
  });
  assert.deepEqual(await history.readAdjustedPriceHistory(tx, range), []);
  assert.match(calls[0].query, /from "price" where/);
  assert.match(calls[0].query, /"price"."adv_observed_at" is not null/);
  const cutoff = "2026-11-09T10:02:03.123456+09:00";
  assert.deepEqual(await history.readAdjustedPriceHistory(tx, { ...range, observedAsOf: cutoff }), []);
  assert.match(calls[1].query, /select distinct on \("price_adjustment_history"."date"\)/);
  assert.match(calls[1].query, /"observed_at" <= \$\d+/);
  assert.match(calls[1].query, /order by "price_adjustment_history"."date" asc, "price_adjustment_history"."observed_at" desc$/);
  assert.ok(calls[1].params.includes(cutoff));
  assert.ok(calls[1].params.includes(range.exchange) && calls[1].params.includes(range.ticker));
  assert.equal(calls.length, 2);
});

test("invalid local cutoffs and inverted business windows never query the database", async () => {
  const tx = drizzle(async () => { throw Error("unexpected DB query"); });
  for (const observedAsOf of ["2026-11-09", "2026-11-09T15:30:00", "2026-02-30T15:30:00Z", "2026-11-09T31:00:00Z", "2026-11-09T10:30:00.1234567Z"]) {
    await assert.rejects(history.readAdjustedPriceHistory(tx, { ...range, observedAsOf }), /시각|날짜/);
  }
  await assert.rejects(history.readAdjustedPriceHistory(tx, { ...range, start: "2018-05-05" }), /시작일/);
});

const { adjustedDetailPrices, withMemberCloses } = loadModules(null)('lib/adjusted-price.ts');
const { aggregateRegisteredCompanyHistory } = loadModules(null)('lib/data/registered-company-history.ts');

test('split and consolidation candidates use a dated listing and a signed integer ratio', () => {
  const load = loadModules(null);
  const { businessDate } = load('lib/data/dto.ts');
  const { shareUnits } = load('config/share-units.ts');
  for (const [listing, events] of Object.entries(shareUnits)) {
    assert.match(listing, /^[0-9A-Z]{6}@\d{4}-\d{2}-\d{2}$/);
    const start = listing.split('@')[1];
    assert.equal(businessDate(start), start);
    assert.ok(Object.keys(events).length, listing);
    for (const [day, factor] of Object.entries(events)) {
      assert.equal(businessDate(day), day, listing);
      assert.ok(day > start, listing + ' ' + day);
      assert.ok(Number.isSafeInteger(factor) && Math.abs(factor) > 1, listing + ' ' + day);
    }
  }
});

test('detail charts and CSV receive adjusted bars, separate official closes and exact shares without filling a gap', () => {
  const price = { open: '100', high: '110', low: '80', close: '90', volume: '9007199254740993',
    advOpen: '50', advHigh: '55', advLow: '40', advClose: '45', advSource: 'krx_adjusted' };
  const rows = [
    { ...price, date: '2018-04-27' },
    { ...price, date: '2018-04-30', volume: '0' },
    { ...price, date: '2018-05-02', advClose: null },
    { ...price, date: '2018-05-03', advHigh: '30' },
  ];
  const bars = adjustedDetailPrices(rows, [{ date: '2018-04-27', shares: '9007199254740995' }]);
  assert.deepEqual(bars.map(row => [row.open, row.high, row.low, row.close]), [
    ['50', '55', '40', '45'], [null, null, null, null], [null, null, null, null], [null, null, null, '45'],
  ]);
  assert.equal(bars[0].volume, price.volume);
  assert.equal(bars[0].shares, '9007199254740995');
  assert.equal(bars[0].officialClose, '90');
  assert.equal(bars[1].shares, null);
  assert.equal(rows[0].close, '90');
});

test('the audited after-hours conflict uses the whole regular bar only under the same observed unit', () => {
  const bar = { open: '100', high: '110', low: '80', close: '90', volume: '10',
    advOpen: '100', advHigh: '115', advLow: '79', advClose: '91', advSource: 'naver' };
  const prices = ['2026-09-11', '2026-09-14', '2026-09-15', '2026-09-16', '2026-10-16', '2026-10-19']
    .map(date => ({ ...bar, date }));
  prices[3].advSource = 'krx_adjusted';
  Object.assign(prices[4], { advOpen: '50', advHigh: '55', advLow: '40', advClose: '45' });
  const caps = prices.map(({ date }, i) => ({ date, shares: i < 2 ? '1' : '2' }));
  const bars = adjustedDetailPrices(prices, caps);
  assert.deepEqual(bars.map(row => row.close), ['91', '91', '90', '91', '45', '91']);
  assert.deepEqual([bars[2].high, bars[2].low], ['110', '80']);
  assert.deepEqual(adjustedDetailPrices(prices, []).map(row => row.close), ['91', '91', '91', '91', '45', '91']);
  assert.equal(adjustedDetailPrices([{ ...prices[2], advClose: null }], caps)[0].close, null);
  assert.equal(adjustedDetailPrices([{ ...prices[2], close: '0', volume: '0' }], caps)[0].officialClose, '0');
});

test('multi-class market caps retain exact totals while sharing only matching same-day quotes', () => {
  const day = '2026-01-01';
  const observations = withMemberCloses([{ securityId: 'common', date: day, marketcap: '105', shares: '3' },
    { securityId: 'common', date: '2026-01-02', marketcap: '111', shares: '3' }], [{ date: day, close: '35' }]);
  const history = aggregateRegisteredCompanyHistory(['common', 'preferred'], [
    ...observations, { securityId: 'preferred', date: day, marketcap: '40', shares: '2', adjustedClose: '20' },
  ]);
  assert.deepEqual(history[0].securityShares, { common: '3', preferred: '2' });
  assert.deepEqual(history[0].securityCloses, { common: '35', preferred: '20' });
  assert.equal(history[0].totalMarketcap, '145');
  assert.equal(history[1].partial, true);
  assert.deepEqual(history[1].securityCloses, { common: null, preferred: null });
  assert.equal(aggregateRegisteredCompanyHistory(['common'], observations)[0].securityCloses, undefined);
});

test('dividend comparison loads paired historical members on demand, maintains listing bounds and preserves zero', async t => {
  const { loadStaticDetailData } = loadModules(null)('lib/static-data.ts');
  const oldFetch = global.fetch;
  t.after(() => { global.fetch = oldFetch; });
  const requested = [];
  const columns = ['date', 'div', 'divState', 'divPresent', 'dps', 'dpsState', 'dpsPresent'];
  const daily = (date, div, dps) => [date, div, 'provided', true, dps, dps === null ? 'source_missing' : 'provided', true];
  const data = {
    '/common': [daily('2010-01-29', '1.3', '80'), daily('2026-10-16', '0.77', '1668')],
    '/preferred': [
      daily('2009-12-30', '1.4', '79'), daily('2010-01-28', '1.4', '0'),
      daily('2010-01-29', '1.2', null), daily('2026-10-16', '1.0', '1669'),
    ],
  };
  global.fetch = async url => {
    requested.push(url);
    return { ok: true, json: async () => ({ schemaVersion: 1, columns, rows: data[url] }) };
  };
  const pack = archive => ({ archive, pair: ['div', 'dps'] });
  const assets = { yearly: { metrics: { dps: pack('/common') } }, memberDividends: {
    common: { pack: pack('/common') }, preferred: { pack: pack('/preferred'), listingDate: '2010-01-01', delistingDate: '2026-10-16' },
  } };
  const csv = await loadStaticDetailData(assets, 'dps', false, false, undefined, { includeCompany: false });
  assert.equal(csv.memberDividends, undefined);
  assert.equal(csv.sourceHistory[0].div, '1.3');
  assert.deepEqual(requested, ['/common']);
  const page = await loadStaticDetailData(assets, 'dps', false, false);
  assert.deepEqual(requested, ['/common', '/preferred']);
  assert.deepEqual(page.memberDividends.preferred, [
    { date: '2010-01-28', div: null, dps: '0' }, { date: '2010-01-29', div: '1.2', dps: null },
  ]);
});
