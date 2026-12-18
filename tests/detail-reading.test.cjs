const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/detail-presentation-loader.cjs');
const load = loader();
const { horizons, periodStart, comparisonHistory, observed, quantiles, valueRuns, medianRevisits } = load('lib/detail-reading.ts');
const { shareUnits } = load('config/share-units.ts');
const { detailObservations, detailAnnualRows } = load('lib/detail-presentation.ts');
const { historyCsvRows } = load('lib/csv/detail.ts');
const { withMarketcapChartRanges } = load('components/detail-chart-observations.ts');

test('all detail horizons use calendar boundaries, preserving a selected day without borrowing listing IDs', () => {
  assert.deepEqual(horizons.map(([id]) => periodStart('2024-02-29',id)), [
    '2023-02-28','2021-02-28','2019-02-28','2014-02-28','2004-02-29',undefined,
  ]);
  const source = new URL('https://cd.test/security/basic/dps/?period=common&capRange=20Y&observation=2025-05-02');
  const peer = withMarketcapChartRanges(source,'/security/preferred/div/#adjusted-close');
  assert.equal(peer.searchParams.get('period'),null);
  assert.equal(peer.searchParams.get('capRange'),'20Y');
  assert.equal(peer.searchParams.get('observation'),'2025-05-02');
  assert.equal(peer.hash,'#adjusted-close');
});

test('BPS and PBR share the same split basis, while the CSV preserves original amounts', () => {
  const source = [
    { date: '2017-12-28', bps: '1156530', pbr: '1.2' },
    { date: '2018-05-03', bps: '1406276', pbr: '1.4' },
    { date: '2018-05-04', bps: '28126', pbr: '1.4' },
    { date: '2018-12-28', bps: '28126', pbr: '1.1' },
    { date: '2019-10-16', bps: '35000', pbr: '1.3' },
  ];
  const inspect = metric => comparisonHistory(metric, detailObservations(source,metric),source,shareUnits['005930@1995-05-02']);
  const bps = inspect('bps');
  assert.equal(bps.events[0].adjusted, true);
  assert.deepEqual(inspect('pbr').companion, bps.rows);
  const [after,before] = detailAnnualRows(bps.rows,'bps');
  assert.equal(before.value, '23130.6');
  assert.equal(after.value, '28126');
  assert.equal(after.changeRate.toFixed(2),'21.60');
  const csv = historyCsvRows({metric:'bps',sourceHistory:source,prices:[{date:source[0].date,close:'53000'}]});
  assert.deepEqual(Object.values(csv[0]),['2017-12-28','1156530','53000']);
});

test('reverse splits preserve signed amounts without rounding the reciprocal', () => {
  const source = [{ date:'2020-03-10',eps:'-1300000' },{ date:'2020-03-11',eps:'-3900000' }];
  const data = comparisonHistory('eps',detailObservations(source,'eps'),source,{'2020-03-11':-3});
  assert.deepEqual(data.rows.map(row => row.value),['-3900000','-3900000']);
});

test('missing the dividend update during a halt cannot authorize a conversion or generate a payout event', () => {
  const source = [
    { date:'2018-04-27', dps:'28550' }, { date:'2018-05-04', dps:'851' },
    { date:'2022-05-02', dps:'1445' }, { date:'2025-04-30', dps:'1445' },
    { date:'2025-05-02', dps:'1447' }, { date:'2025-05-07', dps:null },
    { date:'2025-05-08', dps:'1447' },
  ];
  const data = comparisonHistory('dps',detailObservations(source,'dps'),source,shareUnits['005935@1995-05-02']);
  assert.equal(data.events[0].adjusted,false);
  assert.equal(data.rows[0].value,null);
  const runs = valueRuns(data.rows);
  assert.equal(runs[1].count,2);
  assert.equal(runs[2].first.date,'2025-05-02');
  assert.equal(Number(runs[2].first.value)-Number(runs[2].prior.value),2);
  assert.equal(runs[3].prior,undefined);
});

test('daily PER gaps are distinct from provided zeros and the EPS row uses its own state', () => {
  const source = [
    {date:'2024-05-31', per:null, perState:'source_missing', eps:null, epsState:'source_missing'},
    {date:'2025-04-30', per:'0', eps:'-42'},
    {date:'2025-05-02', per:'12', eps:'442'},
  ];
  const {raw,rows,companion} = comparisonHistory('per',detailObservations(source,'per'),source);
  assert.deepEqual(raw.map(d=>d.value),[null,'0','12']);
  assert.deepEqual(companion.map(d=>d.value),[null,'-42','442']);
  assert.equal(quantiles(rows).median,12);
  assert.equal(observed(rows).length,1);
  assert.equal(quantiles([{date:'2025-04-30', value:'0', partial:true}]),null);
});

test('revisits are counted using prior values, disjoint windows and fully observed follow-ups', () => {
  const data = [1,2,3,4,8,9,2,9,0,0].map((value,i) => ({date:'2020-01-'+String(i+1).padStart(2,'0'),value}));
  assert.deepEqual(medianRevisits(data.slice(0,7),4,2),{attempts:1,hits:1});
  assert.deepEqual(medianRevisits(data.slice(0,6),4,2),{attempts:0,hits:0});
  data[5].value = null;
  assert.deepEqual(medianRevisits(data,4,2),{attempts:0,hits:0});
});


test('the DPS immediately before the split is observed during a trading halt, not on the last traded day', () => {
  const rows = [
    {date:'2018-04-27',dps:'28550'}, {date:'2018-05-02',dps:'42550'},
    {date:'2018-05-03',dps:'42550'}, {date:'2018-05-04',dps:'851'},
  ];
  const data = comparisonHistory('dps',detailObservations(rows,'dps'),rows,shareUnits['005935@1995-05-02']);
  assert.equal(data.events[0].adjusted,true);
  assert.deepEqual(data.rows.map(row => row.value),['571','851','851','851']);
  assert.deepEqual(valueRuns(data.rows).map(r => r.first.date),['2018-04-27','2018-05-02']);
});

test('local range chevrons share the chart period, keep in-range dates and restore the previous interval', async () => {
  const { JSDOM } = require('jsdom');
  const React = require('react');
  const dom = new JSDOM('<div id="mount"></div>', {url:'https://cd.test/security/KOSPI.005930/bps/?period=example&capRange=10Y&observation=2023-12-28#annual-data'});
  const saved = new Map();
  for (const [name,value] of Object.entries({window:dom.window, document:dom.window.document, Event:dom.window.Event, IS_REACT_ACT_ENVIRONMENT:true})) {
    saved.set(name,Object.getOwnPropertyDescriptor(globalThis,name));
    Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
  }
  const { createRoot } = require('react-dom/client');
  const root = createRoot(document.getElementById('mount'));
  const h = React.createElement;
  const { ReadingProvider, ReadingRange, useReading } = load('components/detail-reading.tsx');
  const { useMarketcapChartRange, selectObservation } = load('components/marketcap-chart-range.tsx');
  const rows = [{date:'2002-12-30',value:'100'}, {date:'2023-12-28',value:'200'}];
  function Current() {
    const {period,day,selectDay} = useReading();
    return h('output',{onClick:()=>selectDay('2002-12-30')},period + '/' + day);
  }
  function Page({custom, short}) {
    const {period,select} = useMarketcapChartRange('capRange');
    return h(ReadingProvider,{period,selectPeriod:select,metric:'bps',custom,rows:short ? rows.slice(1) : rows,
      start:periodStart('2026-10-16',period),end:'2026-10-16',prices:[],companion:[],events:[]},
      h(Current),
      h('section',{id:'chart-analysis'},h(ReadingRange,{id:'chart-analysis', title:'연말 BPS'})),
      h('section',{id:'annual-data'}, ...[false,true].map(below =>
        h(ReadingRange,{key:String(below),id:'annual-data',title:'연말 기록',below}))));
  }
  const render = p => React.act(async () => root.render(h(Page,p)));
  const click = selector => React.act(async () => document.querySelector(selector).click());
  const check = (period,day) => {
    const buttons = [...document.querySelectorAll('button')];
    assert.equal(buttons.length,3);
    assert.equal(document.querySelector('output').textContent,period + '/' + day);
    for (const button of buttons) {
      assert.equal(button.getAttribute('aria-expanded'),String(period==='all'));
      assert.equal(button.closest('section').id,button.getAttribute('aria-controls'));
      assert.match(button.getAttribute('aria-label'),period==='all' ? /10년으로 접기/ : /전체 기간 펼치기/);
      assert.doesNotMatch(button.textContent,/더보기/);
    }
    const url = new URL(window.location.href);
    assert.equal(url.searchParams.get('period'),'example');
    assert.equal(url.searchParams.get('observation') ?? '',day);
    assert.equal(url.hash,'#annual-data');
  };
  try {
    await render({});
    check('10Y','2023-12-28');
    await click('output');
    check('all','2002-12-30');
    await click('#chart-analysis button');
    check('10Y','');
    await React.act(async () => selectObservation('2023-12-28',false));
    const section = document.querySelector('#annual-data');
    let shift = 0;
    section.getBoundingClientRect = () => ({top:window.location.search.includes('all') ? 580 : 210});
    window.scrollBy = ({top}) => { shift += top; };
    await click('#annual-data button:last-child');
    check('all','2023-12-28');
    assert.equal(shift,370);
    await click('#chart-analysis button');
    check('10Y','2023-12-28');
    await click('#chart-analysis button');
    await React.act(async () => selectObservation('2002-12-30',false));
    check('all','2002-12-30');
    await click('#annual-data button:first-child');
    check('10Y','');
    for (const props of [{custom:true},{short:true}]) {
      await render(props);
      assert.equal(document.querySelectorAll('button').length,0);
    }
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    for (const [name,descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis,name,descriptor);
      else delete globalThis[name];
    }
  }
});
