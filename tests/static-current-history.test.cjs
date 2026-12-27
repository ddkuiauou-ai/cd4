const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHistoryPackIndex } = require('../scripts/prepare-static-detail-history-packs.cjs');
const { createStaticAssetWriter } = require('../scripts/static-asset-writer.cjs');

function release(t, cutoff, companyCutoff) {
  // A fresh directory has no previous public files, just like a portable daily.
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cd4-history-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const writer = createStaticAssetWriter(directory);
  const inherited = new Set();
  const index = createHistoryPackIndex({ cutoff, companyCutoff, writer, inheritAsset(url) { if (url) inherited.add(url); } });
  return {
    index, inherited, written: writer.assets,
    read: url => JSON.parse(fs.readFileSync(path.join(directory, url), 'utf8')),
    urls: () => new Set([...inherited, ...writer.assets.map(entry => '/' + entry.path)]),
    security: (rows, options, id = 'common') => JSON.parse(JSON.stringify(index.addSecurity(id, rows, options))),
  };
}

function source(...days) {
  return {
    prices: days.map(date => ({ date, open: '3', high: '4', low: '2', close: '3.10', officialClose: '3100', shares: '9007199254740993' })),
    marketcaps: days.map(date => ({ date, marketcap: '90071992547409930000', shares: '9007199254740993' })),
    metrics: days.map(date => ({ date, per: '0', perState: 'provided', eps: null, epsState: 'source_missing',
      pbr: '1.00', bps: '14', div: '0.0', dps: '0' })),
  };
}

test('indexed extraction publishes five current tables once per security and keeps independent archives', t => {
  const build = release(t, '2026-01-12');
  const days = Array.from({ length: 10 }, (_, i) => '2026-01-' + String(i + 2).padStart(2, '0'));
  const rows = source('2025-12-30', ...days, '2026-01-13');
  const yearly = build.security(rows);
  const { prices, marketcap, metrics } = yearly;
  const current = build.read(prices.current);
  assert.equal(build.written.length, 6);
  assert.equal(current.schemaVersion, 1);
  assert.deepEqual(Object.keys(current.tables), ['prices', 'marketcap', 'per', 'pbr', 'div']);
  for (const [field, pack] of Object.entries({ prices, marketcap, per: metrics.per, pbr: metrics.pbr, div: metrics.div })) {
    assert.equal(pack.currentTable, field);
    assert.equal(pack.current, prices.current);
    assert.deepEqual(pack.currentDates, [days[0], days.at(-1)]);
    assert.deepEqual(pack.archiveDates, ['2025-12-30', '2025-12-30']);
    assert.equal(pack.latestDate, days.at(-1));
    assert.equal(current.tables[field].schemaVersion, 1);
    assert.deepEqual(current.tables[field].rows.map(row => row[0]), days);
    const archive = build.read(pack.archive);
    assert.deepEqual(archive.columns, current.tables[field].columns);
    assert.deepEqual(archive.rows.map(row => row[0]), ['2025-12-30']);
  }
  assert.equal(prices.warmupThrough, days.at(-1));
  assert.deepEqual(metrics.per, metrics.eps);
  assert.deepEqual(metrics.pbr, metrics.bps);
  assert.deepEqual(metrics.div, metrics.dps);
  assert.deepEqual(current.tables.per.rows[0], [days[0], '0', 'provided', true, null, 'source_missing', true]);
  assert.deepEqual(current.tables.marketcap.rows[0], [days[0], '90071992547409930000', '9007199254740993']);
  assert.deepEqual(build.security(rows, {}, 'identical'), yearly);
  assert.equal(build.written.length, 6);
  rows.prices[1].close = '3.11';
  const preferred = build.security(rows, {}, 'preferred');
  assert.equal(preferred.metrics.div.archive, metrics.div.archive);
  assert.notEqual(preferred.metrics.div.current, metrics.div.current);
  assert.equal(preferred.metrics.div.current, preferred.prices.current);
  assert.equal(build.written.length, 7);
});

test('sparse current data has no empty table pointers and company history keeps its own cutoff', t => {
  const build = release(t, '2027-01-04', '2026-12-30');
  const rows = source('2026-12-30');
  const past = build.security(rows);
  assert.equal(past.prices.current, undefined);
  assert.equal(past.prices.currentTable, undefined);
  assert.equal(build.written.length, 5);
  rows.marketcaps.push(...source('2027-01-04').marketcaps);
  const sparse = build.security(rows, {}, 'sparse');
  assert.deepEqual(Object.keys(build.read(sparse.marketcap.current).tables), ['marketcap']);
  assert.equal(sparse.prices.current, undefined);
  assert.equal(sparse.metrics.eps.currentTable, undefined);
  const company = build.index.addCompany('parent', [{ date: '2026-12-30', totalMarketcap: '100' },
    { date: '2027-01-04', totalMarketcap: '200' }], ['date', 'totalMarketcap']);
  assert.equal(company.currentTable, undefined);
  assert.deepEqual(build.read(company.current).rows, [['2026-12-30', '100']]);
});

test('company price and member dividends select the correct generated tables for each security', async t => {
  const { loader } = require('./helpers/detail-presentation-loader.cjs');
  const { loadStaticDetailData } = loader()('lib/static-data.ts');
  const date = '2026-10-07';
  const build = release(t, date);
  const rows = source(date);
  const common = build.security(rows);
  rows.prices[0].close = '2.50';
  rows.metrics[0].dps = '25';
  const preferred = build.security(rows, {}, 'preferred');
  const companyHistory = build.index.addCompany('parent', [{ date, totalMarketcap: '100' }], ['date', 'totalMarketcap']);
  const memberDividends = { common: { pack: common.metrics.div }, preferred: { pack: preferred.metrics.div } };
  const requests = t.mock.method(globalThis, 'fetch', async url => ({ ok: true, json: async () => build.read(url) }));
  const [cap, dividend] = await Promise.all([
    loadStaticDetailData({ yearly: { companyHistory, prices: common.prices } }, 'marketcap', true),
    loadStaticDetailData({ yearly: preferred, memberDividends }, 'dps'),
  ]);
  assert.equal(cap.sourceHistory[0].totalMarketcap, '100');
  assert.equal(cap.prices[0].close, '3.10');
  assert.equal(dividend.prices[0].close, '2.50');
  assert.equal(dividend.memberDividends.common[0].dps, '0');
  assert.equal(dividend.memberDividends.preferred[0].dps, '25');
  assert.equal(requests.mock.callCount(), 3);
});

test('daily from private sources reuses archive URLs and matches an independent full across January', t => {
  const start = release(t, '2026-12-29');
  const prior = start.security(source('2025-12-30', '2026-12-29'));
  const rows = source('2025-12-30', '2026-12-29', '2026-12-30');
  const daily = release(t, '2026-12-30');
  const updated = daily.security(rows, { prior });
  const full = release(t, '2026-12-30');
  assert.deepEqual(updated, full.security(rows));
  assert.deepEqual(daily.urls(), full.urls());
  assert.equal(daily.inherited.size, 5);
  assert.equal(daily.written.length, 1);
  assert.notEqual(updated.prices.current, prior.prices.current);
  const januaryRows = source('2025-12-30', '2026-12-29', '2026-12-30', '2027-01-04');
  const january = release(t, '2027-01-04');
  const rolled = january.security(januaryRows, { prior: updated });
  const januaryFull = release(t, '2027-01-04');
  assert.deepEqual(rolled, januaryFull.security(januaryRows));
  assert.deepEqual(january.urls(), januaryFull.urls());
  assert.equal(january.inherited.size, 0);
  assert.deepEqual(january.read(rolled.prices.archive).rows.map(row => row[0]), ['2025-12-30', '2026-12-29', '2026-12-30']);
  assert.deepEqual(january.read(rolled.metrics.eps.current).tables.per.rows.map(row => row[0]), ['2027-01-04']);
});

test('newly ended security switches once to the same standalone files as full and keeps them across years', t => {
  const through = '2026-10-07';
  const rows = source('2025-12-30', through, '2026-10-08');
  const prior = release(t, through).security(rows);
  const transition = release(t, '2026-10-08');
  const ended = transition.security(rows, { through, prior });
  const full = release(t, '2026-10-08');
  assert.deepEqual(ended, full.security(rows, { through }));
  assert.deepEqual(transition.urls(), full.urls());
  assert.equal(transition.inherited.size, 5);
  assert.equal(ended.prices.currentTable, undefined);
  assert.deepEqual(transition.read(ended.prices.current).rows.map(row => row[0]), [through]);
  const next = release(t, '2027-01-04');
  assert.deepEqual(next.security(rows, { through, prior: ended }), ended);
  assert.deepEqual(next.urls(), full.urls());
  assert.equal(next.written.length, 0);
});
