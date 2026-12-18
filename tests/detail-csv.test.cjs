const test = require('node:test');
const assert = require('node:assert/strict');
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { createBusinessPageLoader } = require('./helpers/business-page-loader.cjs');
const { load } = createBusinessPageLoader();
const { historyCsvRows, priceCsvRows } = load('lib/csv/detail.ts');
const { serializeCsvRows } = load('lib/csv/ranking.ts');
const { DetailCsvPreview } = load('components/detail-csv-preview.tsx');

const prices = [
  { date:'2018-05-04', close:'51900', officialClose:'2595000' },
  { date:'2026-10-01', close:null, officialClose:'101' },
  { date:'2026-10-02', close:'100' },
  { date:'2026-10-04', close:'105' },
];
const columns = {
  marketcap:'시가총액(원)', per:'PER(배)', pbr:'PBR(배)', eps:'EPS(원)', bps:'BPS(원)',
  dps:'주당배당금(원)', div:'배당수익률(%)',
};
for (const [metric, label] of Object.entries(columns)) {
  test(metric + ' CSV keeps raw units and zero, joins adjusted close only by exact day and leaves gaps blank', () => {
    const sourceHistory = [
      { date:'2018-05-04', [metric]:'9007199254740993', id:'hidden' },
      { date:'2026-10-01', [metric]:0, [metric+'State']:'provided' },
      { date:'2026-10-02', [metric]:'123', [metric+'State']:'source_missing' },
      { date:'2026-10-03', [metric]:metric === 'eps' ? '-25.00' : '50.10' },
      { date:'2026-02-30', [metric]:'999' },
    ];
    const result = historyCsvRows({ sourceHistory, prices, metric });
    assert.deepEqual(serializeCsvRows(result).split('\n'), [
      '날짜,'+label+',수정종가(원)',
      '2018-05-04,9007199254740993,51900',
      '2026-10-01,0,',
      '2026-10-02,,100',
      metric === 'eps' ? '2026-10-03,-25.00,' : '2026-10-03,50.10,',
    ]);
  });
}

test('company preview shows the same representative close, partial-total gaps and latest three file rows', () => {
  const props = { metric:'marketcap', companyPage:true, prices, sourceHistory: [
    { date:'2018-05-04', totalMarketcap:'21' },
    { date:'2026-10-01', totalMarketcap:'9007199254740993' },
    { date:'2026-10-02', totalMarketcap:'1200', partial:true },
    { date:'2026-10-03', totalMarketcap:'1210' },
  ] };
  const text = renderToStaticMarkup(createElement(DetailCsvPreview, props));
  assert.match(text, /기업 합산 시가총액\(원\).*대표 보통주 수정종가\(원\)/);
  assert.match(text, /9,007,199,254,740,993.*2026-10-02.*<td>—<\/td><td>100<\/td>.*1,210/);
  assert.match(text, /<summary>.*4행.*2018-05-04 ~ 2026-10-03.*<\/summary>/);
  assert.doesNotMatch(text.split('</summary>')[1], /2018-05-04|1,?200|2,?595,?000/);
  assert.match(serializeCsvRows(historyCsvRows(props)), /2018-05-04,21,51900\n2026-10-01,9007199254740993,\n2026-10-02,,100/);
});

test('standalone price CSV retains adjusted OHLCV and never falls back to the official close at a gap', () => {
  const csv = serializeCsvRows(priceCsvRows([{ ...prices[0], open:'53000', high:'54000', low:'51000', volume:'12345' }, prices[1]]));
  assert.equal(csv, '거래일,수정시가(원),수정고가(원),수정저가(원),수정종가(원),거래량(주)\n2018-05-04,53000,54000,51000,51900,12345\n2026-10-01,,,,,');
});

test('deferred CSV reads all packs once, keeps listing and publication boundaries, ignores chart start and pair-only dates', async t => {
  const requests = [];
  const payload = {
    '/per-old': [['2001-01-02','5',true], ['2010-10-01','0',true]],
    '/per-new': [['2026-10-01',null,false], ['2026-10-02','11',true], ['2026-10-05','9',true]],
    '/price-old': [['2001-01-02','888'], ['2010-10-01','20']],
    '/price-new': [['2026-10-02','45'], ['2026-10-05','58']],
  };
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    const columns = url.startsWith('/per-') ? ['date','per','perPresent'] : ['date','close'];
    return { ok:true, json:async () => ({ schemaVersion:1, columns, rows:payload[url] }) };
  });
  let deferred;
  const { load: loadStatic } = createBusinessPageLoader({
    './detail-surface':{ DetailSurface: props => { deferred = props.deferredHistory; return null; } },
    'next/navigation':{ useSearchParams: () => new URLSearchParams() },
  });
  const { StaticDetailClient } = loadStatic('components/static-detail-client.tsx');
  const assets = { historyCutoff:'2026-10-02', yearly:{
    metrics:{ per:{archive:'/per-old',current:'/per-new',pair:['per','eps'],currentStart:'2026-01-01'} },
    prices:{archive:'/price-old',current:'/price-new',currentStart:'2026-01-01'},
  } };
  const security = { listingPeriods:[{ periodId:'current', listingDate:'2010-01-01', delistingDate:null }] };
  const initial = { security, metric:'per', companySecs:[], search:{start:'2026-01-01'}, prices:[], history:[], sourceHistory:[] };
  renderToStaticMarkup(createElement(StaticDetailClient, { assets, initial }));
  assert.equal(requests.length, 0);
  for (let i = 0; i < 2; i++) {
    const [sourceHistory, quotes] = await Promise.all([deferred.loadCsvRows(), deferred.loadPriceCsvRows()]);
    const csv = serializeCsvRows(historyCsvRows({metric:'per',sourceHistory,prices:quotes}));
    assert.equal(csv, '날짜,PER(배),수정종가(원)\n2010-10-01,0,20\n2026-10-02,11,45');
  }
  assert.deepEqual(requests.sort(), Object.keys(payload).sort());
});
