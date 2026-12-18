const assert = require('node:assert/strict');
const test = require('node:test');
const { fixture, loadModules, day } = require('./helpers/business-data.cjs');
const csv = loadModules()('lib/csv/ranking.ts');
const makeRow = (value = '9007199254740993') => ({ currentRank: 1, priorRank: null, companyId: 'company-1',
  securityId: 'security-1', name: '회사, "인용"\n두 줄', ticker: '000001', exchange: 'KOSPI', type: '보통주', value, metricDate: '2026-10-02', close: '123456' });
const makeSnapshot = rows => ({ scope: 'security', metric: 'marketcap', rows, totalCount: rows.length,
  rankDate: '2026-10-02', referenceDate: '2026-10-02', generatedAt: '2026-10-03T01:00:00Z',
  scopeKey: 'krx-all', revision: '9007199254740993', calculationId: 'example-calculation' });

const basis = snapshot => {
  const metadata = { ...snapshot };
  delete metadata.rows;
  return metadata;
};

test('CSV preserves exact decimal/revision, quote/newline escaping, leading-zero ticker and missing/zero/negative values', () => {
  const rows = [makeRow(), makeRow(0), makeRow(-5), makeRow(null)];
  const text = csv.serializeRankingCsv(makeSnapshot(rows));
  assert.equal(text.charCodeAt(0), 0xfeff); assert.match(text, /9007199254740993/);
  assert.match(text, /'000001/); assert.match(text, /"회사, ""인용""\n두 줄"/);
  const [header, ...records] = csv.parseCsvRecords(text);
  assert.deepEqual(header, ['순위','종목코드','시장','종목명','시가총액(원)','기준일 종가(원)']);
  assert.deepEqual(records.map(row => row.slice(4)), [['9007199254740993','123456'],['0','123456'],['-5','123456'],['','123456']]);
  assert.doesNotMatch(text, /example-calculation|company-1|security-1/);
  const metadata = csv.readRankingCsvMetadata(text, basis(makeSnapshot(rows)));
  assert.equal(metadata.revision, '9007199254740993'); assert.equal(metadata.scopeKey, 'krx-all');
  assert.equal(metadata.totalCount, 4);
});

test('company CSV explicitly labels the representative security and keeps the full integer', () => {
  const text = csv.serializeRankingCsv({ ...makeSnapshot([makeRow()]), scope: 'company' });
  const [header, values] = csv.parseCsvRecords(text);
  assert.deepEqual(header, ['순위','대표 종목코드','시장','기업명','기업 합산 시가총액(원)','대표 종목 기준일 종가(원)']);
  assert.equal(values[4], '9007199254740993');
  assert.equal(values[5], '123456');
});

test('export reads all rows with one header, uses rank observation date, propagates failures', async () => {
  const { state, load } = fixture(); const data = load('lib/data/ranking-export.ts');
  const result = await data.getWholeRankingExport('security', 'per');
  assert.equal(result.revision, '1'); assert.equal(result.rankDate, '2026-10-02'); assert.equal(result.rows[0].value, '-5');
  assert.equal(result.rows[0].metricDate, '2026-10-02');
  assert.deepEqual(state.transactions[0], { isolationLevel: 'repeatable read', accessMode: 'read only' });
  state.faults.add('rows'); await assert.rejects(data.getWholeRankingExport('security', 'per'), /unavailable/);
});

test('ranking CSV joins only reference-day closes in a batch and leaves unmatched prices blank', async () => {
  const { state, load } = fixture(); const data = load('lib/data/ranking-export.ts');
  state.securities[0].delistingDate = null;
  state.prices = [
    {securityId:'security-1', date:day('2026-10-01'), close:'131'},
    {securityId:'security-2', date:day('2026-10-02'), close:'152'},
  ];
  assert.equal((await data.getWholeRankingExport('security', 'per')).rows[0].close, null);
  state.prices.push({securityId:'security-1',date:day('2026-10-02'),close:'142',advClose:'7100'});
  const result = await data.getWholeRankingExport('security', 'per');
  assert.equal(result.rows[0].close, '142');
  const company = await data.getWholeRankingExport('company', 'marketcap');
  assert.equal(company.rows[0].close, '142');
  assert.equal(company.rows[0].ticker, '000001');
  assert.equal(state.queries.filter(q => q.table === 'price').length, 3);
  state.faults.add('price'); await assert.rejects(data.getWholeRankingExport('security', 'per'), /unavailable/);
});

test('download distinguishes unpublished, published zero and changed revision', async () => {
  const { state, load } = fixture(); const data = load('lib/data/ranking-export.ts');
  const changed = await data.createRankingCsvResponse('security', 'per', '2'); assert.equal(changed.status, 409);
  state.publications.find(row => row.resultKind === 'security_rank').includedCount = 0; state.ranks = [];
  const zero = await data.createRankingCsvResponse('security', 'per'); assert.equal(zero.status, 200);
  assert.equal(zero.headers.get('x-ranking-row-count'), '0'); assert.equal(zero.headers.get('x-ranking-revision'), '1');
  assert.equal(zero.headers.get('cache-control'), 'no-store');
  const zeroText = await zero.text();
  assert.equal(zeroText, '순위,종목코드,시장,종목명,PER(배),기준일 종가(원)');
  const metadata = csv.readRankingCsvResponseMetadata(zeroText, zero.headers);
  for (const invalid of ['', 'zero', '0.0', '0e5']) {
    const headers = new Headers(zero.headers);
    headers.set('X-Ranking-Row-Count', invalid);
    assert.throws(() => csv.readRankingCsvResponseMetadata(zeroText, headers), /행 개수/);
  }
  assert.equal(metadata.totalCount, 0); assert.equal(metadata.scope, 'security'); assert.equal(metadata.metric, 'per');
  assert.equal(metadata.scopeKey, 'krx-all'); assert.equal(metadata.referenceDate, '2026-10-02');
  assert.equal(metadata.revision, '1'); assert.equal(metadata.calculationId, '11111111-1111-4111-8111-111111111111');
  assert.throws(() => csv.readRankingCsvMetadata(zeroText), /공개 기준/);
  state.publications = [];
  assert.equal((await data.createRankingCsvResponse('security', 'per')).status, 404);
});

test('header/result row-count mismatch never exports partial results as successful CSV', async () => {
  const { state, load } = fixture();
  state.publications.find(row => row.resultKind === 'security_rank').includedCount = 2;
  await assert.rejects(load('lib/data/ranking-export.ts').getWholeRankingExport('security', 'per'), /행 개수/);
});

test('Korea business dates and malformed/truncated CSV checks remain exact', () => {
  assert.equal(csv.csvDate(new Date('2000-01-03T15:00:00Z')), '2000-01-04');
  const sample = makeSnapshot([makeRow(), makeRow(0)]);
  const text = csv.serializeRankingCsv(sample);
  assert.throws(() => csv.readRankingCsvMetadata('<html>failure</html>', basis(sample)), /형식/);
  assert.throws(() => csv.readRankingCsvMetadata(text.split('\n').slice(0, 2).join('\n'), basis(sample)), /인용/);
  assert.throws(() => csv.readRankingCsvMetadata(text, { ...basis(sample), totalCount: 3 }), /행 개수/);
  assert.throws(() => csv.readRankingCsvMetadata(text, { ...basis(sample), metric:'per' }), /형식/);
});

test('published and live ranking files use the same columns with publication metadata outside the body', () => {
  const snapshot = makeSnapshot([makeRow()]);
  const text = csv.serializeRankingCsv(snapshot);
  assert.equal(csv.readRankingCsvMetadata(text, basis(snapshot)).generatedAt, snapshot.generatedAt);
  assert.equal(csv.serializeRankingCsv({ ...snapshot, revision: '4', generatedAt: '2026-10-13' }), text);
});
