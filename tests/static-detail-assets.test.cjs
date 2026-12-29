const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { JSDOM } = require('jsdom');
const { loader, renderToStaticMarkup } = require('./helpers/detail-presentation-loader.cjs');

const table = (columns, rows) => ({schemaVersion: 1, columns, rows});
const publication = {asOf:'2026-10-08', revision:'3', scopeKey:'krx-all'};
const security = {securityId:'security-one', routeCode:'KOSPI.000001', name:'Example', korName:'예시', ticker:'000001', exchange:'KOSPI', type:'보통주', state:'published', publication, pbr:'2', pbrState:'provided', pbrDate:'2026-10-08', bps:'-1', bpsState:'provided', bpsDate:'2026-10-08', price:'100', priceState:'provided', priceDate:'2026-10-08', prices:[], marketcaps:[], company:null};
const rows = [{date:'2026-09-29', pbr:'999', pbrState:'provided', bps:'9007199254740993'}, {date:'2026-10-01', pbr:'0', pbrState:'provided', bps:null}, {date:'2026-10-08', pbr:'2', pbrState:'provided', bps:'-1'}];
const props = {security, company:null, companySecs:[], ranking:{currentRank:1, rankDate:'2026-10-08'}, neighbors:[], history:rows.map(row=>({date:row.date,value:row.pbr,state:row.pbrState})), sourceHistory:rows, prices:[{date:'2026-10-08',close:'100',open:'90',high:'105',low:'87',rate:0,volume:'9007199254740993'}], metric:'pbr', basic:false, search:{}};

function presentationLoader(extra = {}) {
  const empty = () => null;
  const named = (...keys) => Object.fromEntries(keys.map(key=>[key,empty]));
  let downloaded;
  const load = loader({
    '@/components/sticky-company-header':{StickyCompanyHeader:({displayName,historyAction})=>React.createElement('div',{'data-detail-header':true},
      React.createElement('h1',null,displayName),historyAction)},
    '@/components/company-financial-tabs':named('CompanyFinancialTabs'),
    '@/components/recent-security-tracker':named('RecentSecurityTracker'),
    '@/components/recent-securities-sidebar':named('RecentSecuritiesSidebar'),
    '@/components/page-navigation':named('PageNavigation'),
    '@/components/interactive-chart-section':named('InteractiveChartSection'),
    '@/components/detail-history-chart':named('DetailHistoryChart'),
    '@/components/restored-detail-charts':{
      ...named('DetailFinancialAnalysis','DetailPriceHistory','DividendComparisonChart'),
      DetailAnnualHistory:({rows})=>React.createElement('div',{'data-testid':'annual'},JSON.stringify(rows)),
    },
    '@/components/CsvDownloadButton':{CsvDownloadButton:value=>{downloaded=value;return React.createElement('button',{disabled:!value.data?.length},value.label);}},
    '@/components/share-button':{__esModule:true,default:empty},
    '@/components/header-rank':{__esModule:true,default:empty},
    ...extra,
  });
  return {load, csv:()=>downloaded};
}

function replaceGlobals(values) {
  const prior = new Map(Object.keys(values).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for (const [key,value] of Object.entries(values)) Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  return () => {for(const [key,descriptor] of prior) if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];};
}

test('tuple assets retain exact decimal strings, nulls, real zero and coverage and reject malformed tables',()=>{
  const {decodeStaticTable}=loader()('lib/static-data.ts');
  const coverage={one:'9007199254740993',two:null};
  assert.deepEqual(decodeStaticTable(table(['date','value','coverage'],[['2026-10-08','9007199254740993',coverage],['2026-10-09','0',null]])),[
    {date:'2026-10-08',value:'9007199254740993',coverage},{date:'2026-10-09',value:'0',coverage:null},
  ]);
  for(const invalid of [null,{}, {...table([],[]),schemaVersion:2},table(['date','date'],[]),table(['date'],[[]]),table([1],[])])assert.throws(()=>decodeStaticTable(invalid));
});

test('immutable asset requests share one promise and a failed request can be retried',async()=>{
  let calls=0;
  const restore=replaceGlobals({fetch:async url=>{calls++;if(url==='/retry'&&calls===2)return {ok:false};return {ok:true,json:async()=>table(['value'],[['9007199254740993']])};}});
  try{
    const {loadStaticRows}=loader()('lib/static-data.ts');
    const first=loadStaticRows('/shared');
    assert.equal(loadStaticRows('/shared'),first);
    assert.equal((await first)[0].value,'9007199254740993');
    await loadStaticRows('/shared');assert.equal(calls,1);
    await assert.rejects(loadStaticRows('/retry'));
    assert.equal((await loadStaticRows('/retry'))[0].value,'9007199254740993');assert.equal(calls,3);
  }finally{restore();}
});

test('long browsing sessions release old tables while hot data and all pending requests remain shared',async()=>{
  const calls=new Map();let finishSlow;
  const slow=new Promise(resolve=>{finishSlow=resolve;});
  const response=url=>({ok:true,json:async()=>table(['value'],[[url]])});
  const restore=replaceGlobals({fetch:url=>{
    calls.set(url,(calls.get(url)||0)+1);
    if(url==='/slow')return slow;
    if(url==='/malformed'&&calls.get(url)===1)return Promise.resolve({ok:true,json:async()=>({schemaVersion:99})});
    return Promise.resolve(response(url));
  }});
  try{
    const {loadStaticRows}=loader()('lib/static-data.ts');
    const pending=loadStaticRows('/slow');
    await loadStaticRows('/hot');
    for(let index=0;index<100;index++){
      await loadStaticRows(`/entry/${index}`);
      if(index%5===0)await loadStaticRows('/hot');
    }
    assert.equal(loadStaticRows('/slow'),pending,'cache pressure must not duplicate an unresolved request');
    await loadStaticRows('/hot');await loadStaticRows('/entry/99');
    assert.equal(calls.get('/hot'),1);assert.equal(calls.get('/entry/99'),1);
    assert.equal((await loadStaticRows('/entry/0'))[0].value,'/entry/0');assert.equal(calls.get('/entry/0'),2,'an old decoded history is released and may be loaded again');
    finishSlow(response('/slow'));assert.equal((await pending)[0].value,'/slow');assert.equal(calls.get('/slow'),1);
    await assert.rejects(loadStaticRows('/malformed'));
    assert.equal((await loadStaticRows('/malformed'))[0].value,'/malformed');assert.equal(calls.get('/malformed'),2,'invalid asset data must not remain cached');
  }finally{restore();}
});

test('an oversized history remains usable without retaining it or flushing smaller shared histories',async()=>{
  const calls=new Map();
  const restore=replaceGlobals({fetch:async url=>{
    calls.set(url,(calls.get(url)||0)+1);
    return {ok:true,json:async()=>table(['value'],url==='/large'?Array(100_001).fill(['9007199254740993']):[['small']])};
  }});
  try{
    const {loadStaticRows}=loader()('lib/static-data.ts');
    await loadStaticRows('/small');
    const large=await loadStaticRows('/large');assert.equal(large.length,100_001);assert.equal(large.at(-1).value,'9007199254740993');
    await loadStaticRows('/small');assert.equal(calls.get('/small'),1,'an oversized table must not flush reusable small data');
    await loadStaticRows('/large');assert.equal(calls.get('/large'),2,'oversized decoded data is released after its consumer finishes');
  }finally{restore();}
});

test('PBR source membership and states survive missing BPS dependencies and parallel asset loading',async()=>{
  const sources={
    '/pbr':table(['date','pbr','pbrState'],rows.map(row=>[row.date,row.pbr,row.pbrState])),
    '/bps':table(['date','bps','bpsState'],[['2026-09-29','9007199254740993','provided'],['2026-10-08','-1','provided']]),
    '/prices':table(['date','close'],[['2026-10-08','100']]),
  };
  const calls=[];
  const restore=replaceGlobals({fetch:async url=>{calls.push(url);return {ok:true,json:async()=>sources[url]};}});
  try{
    const {loadStaticDetailData}=loader()('lib/static-data.ts');
    const data=await loadStaticDetailData({metrics:{pbr:'/pbr',bps:'/bps'},prices:'/prices'},'pbr');
    assert.deepEqual(data.sourceHistory,[{...rows[0],bpsState:'provided'},rows[1],{...rows[2],bpsState:'provided'}]);
    assert.deepEqual(new Set(calls),new Set(['/pbr','/bps','/prices']));
  }finally{restore();}
});

test('current security tables share a single download without mixing price, paired metrics or past years', async () => {
  const pack = currentTable => ({ current: '/stock', currentTable, currentStart: '2026-01-01' });
  const pair = { ...pack('per'), archive: '/archive', pair: ['per', 'eps'] };
  const yearly = { prices: pack('prices'), marketcap: pack('marketcap'), metrics: { per: pair, eps: pair } };
  const files = {
    '/archive': table(['date', 'per', 'perPresent'], [['2025-12-30', '15.000', true]]),
    '/stock': { schemaVersion: 1, tables: {
      prices: table(['date', 'close'], [['2026-01-02', '9007199254740993']]),
      marketcap: table(['date', 'marketcap'], [['2026-01-02', '9007199254740993123456']]),
      per: table(['date', 'per', 'perPresent', 'eps', 'epsPresent', 'epsState'], [
        ['2026-01-02', '0', true, null, true, 'source_missing'],
        ['2026-01-05', null, false, '-1.20', true, 'provided'],
      ]),
    } },
  };
  const requests = [];
  const restore = replaceGlobals({ fetch: async url => {
    requests.push(url);
    return { ok: true, json: async () => files[url] };
  } });
  try {
    const { loadStaticDetailData, loadYearlyHistory } = loader()('lib/static-data.ts');
    const current = metric => loadStaticDetailData({ yearly }, metric, false, true, { start: '2026-01-01' });
    const [per, eps, cap] = await Promise.all(['per', 'eps', 'marketcap'].map(current));
    assert.deepEqual(requests, ['/stock']);
    assert.deepEqual(per.sourceHistory.map(row => row.per), ['0']);
    assert.deepEqual(eps.sourceHistory.map(row => [row.eps, row.epsState]), [[null, 'source_missing'], ['-1.20', 'provided']]);
    assert.equal(cap.sourceHistory[0].marketcap, '9007199254740993123456');
    assert.equal(per.prices[0].close, '9007199254740993');
    assert.deepEqual((await loadYearlyHistory(pair, { end: '2025-12-31' })).map(row => row.per), ['15.000']);
    const csv = await loadStaticDetailData({ yearly }, 'per');
    assert.deepEqual(csv.sourceHistory.map(row => row.per), ['15.000', '0']);
    assert.deepEqual(requests, ['/stock', '/archive']);
  } finally { restore(); }
});

test('a missing or invalid table does not leave a failed current file cached', async () => {
  const files = [{}, { prices: table(['date'], [[]]) }, { prices: table(['date'], [['2026-01-02']]) }];
  const restore = replaceGlobals({ fetch: async () => ({ ok: true, json: async () => ({ schemaVersion: 1, tables: files.shift() }) }) });
  try {
    const { loadYearlyHistory } = loader()('lib/static-data.ts');
    const read = () => loadYearlyHistory({ current: '/retry-stock', currentTable: 'prices' });
    await assert.rejects(read(), /필요한 표/);
    await assert.rejects(read(), /열 개수/);
    assert.deepEqual(await read(), [{ date: '2026-01-02' }]);
  } finally { restore(); }
});

test('PER period and CSV reuse the yearly metric files and load the independent price files on demand', async () => {
  const perHistory = {
    metric: { archive: '/per-before', current: '/per-current', currentStart: '2026-01-01' },
    prices: { archive: '/prices-before', current: '/prices-current', currentStart: '2026-01-01' },
  };
  const tables = {
    '/per-before': table(['date', 'per', 'eps', 'perState'], [['2025-12-30', null, null, 'source_missing']]),
    '/per-current': table(['date', 'per', 'eps', 'perState'], [['2026-01-02', '0', '-1.250', 'provided']]),
    '/prices-before': table(['date', 'close'], []),
    '/prices-current': table(['date', 'close'], [['2026-01-02', '9007199254740993']]),
  };
  const requests = [];
  const restore = replaceGlobals({ fetch: async url => {
    requests.push(url);
    return { ok: true, json: async () => tables[url] };
  }});
  try {
    const { loadStaticDetailData, loadYearlyHistory } = loader()('lib/static-data.ts');
    const current = await loadStaticDetailData({ perHistory }, 'per', false, false, { start: '2026-01-01' });
    assert.deepEqual(current.sourceHistory.map(row => row.date), ['2026-01-02']);
    assert.deepEqual(requests, ['/per-current']);
    const archive = await loadYearlyHistory(perHistory.metric, { end: '2025-12-31' });
    assert.deepEqual(archive.map(row => row.date), ['2025-12-30']);
    assert.deepEqual(requests, ['/per-current', '/per-before']);
    const [chart, csv] = await Promise.all([
      loadStaticDetailData({ perHistory }, 'per', false, false),
      loadYearlyHistory(perHistory.metric),
    ]);
    assert.deepEqual(chart.sourceHistory, csv);
    assert.deepEqual(csv.map(row => [row.date, row.per, row.eps, row.perState]), [
      ['2025-12-30', null, null, 'source_missing'], ['2026-01-02', '0', '-1.250', 'provided'],
    ]);
    assert.deepEqual(chart.prices, []);
    assert.deepEqual(requests, ['/per-current', '/per-before']);
    const full = await loadStaticDetailData({ perHistory }, 'per');
    assert.deepEqual(full.prices, [{ date: '2026-01-02', close: '9007199254740993' }]);
    assert.deepEqual(requests, ['/per-current', '/per-before', '/prices-before', '/prices-current']);
  } finally { restore(); }
});

test('optimized static props omit full histories while preserving official quote, default statistics and annual SSR',async()=>{
  const context=presentationLoader({'@/lib/data/detail-snapshot':{getSecurityDetailSnapshot:async()=>({...props,priceHistory:props.prices,history:rows})},'@/lib/static-build/server':{getStaticDetailAssets:()=>({metrics:{pbr:'/pbr',bps:'/bps'},prices:'/prices'})}});
  const surface=context.load('components/detail-surface.tsx');
  const {compactDetailProps}=context.load('components/restored-detail-page.tsx');
  const initial={...compactDetailProps({...props,neighbors:[{securityId:'other',currentRank:2,value:'9007199254740993.25'}],security:{...security,prices:props.prices,marketcaps:[{date:'2026-01-01',marketcap:'9876543210123456789'}]}}),initialAnalysis:surface.prepareDetailAnalysis(props)};
  assert.deepEqual(initial.history,[]);assert.deepEqual(initial.sourceHistory,[]);assert.equal('prices' in initial.security,false);assert.equal('marketcaps' in initial.security,false);
  assert.deepEqual(initial.prices,props.prices);assert.equal(initial.initialAnalysis.summary.count,3);assert.equal(initial.initialAnalysis.annualRows[0].value,'2');
  assert.equal(initial.security.bps,'-1');assert.equal(initial.neighbors[0].value,'9007199254740993.25');
  assert.doesNotMatch(JSON.stringify(initial),/9876543210123456789/);
  const html=renderToStaticMarkup(React.createElement(surface.DetailSurface,{...initial,historyPending:true}));
  assert.match(html,/평균 PBR/);assert.match(html,/실제 관측 3개/);assert.match(html,/data-testid="annual"/);assert.match(html,/2026-10-08/);assert.match(html,/전체 이력 CSV/);
  const fragment = JSDOM.fragment(html);
  const data = [...fragment.querySelectorAll('script[type="application/ld+json"]')]
    .map(script => JSON.parse(script.textContent)).find(node => node['@type'] === 'Dataset');
  assert.match(data.name, /예시\(000001\).*PBR/);
  assert.equal(data.temporalCoverage, '2026-09-29/2026-10-08');
  assert.deepEqual(data.variableMeasured, ['날짜', 'PBR(배)', '수정종가(원)']);
  assert.equal(data.distribution, undefined, 'a browser-generated CSV has no HTTP URL');
  assert.ok(fragment.getElementById(new URL(data['@id']).hash.slice(1)));
  assert.match(fragment.querySelector('#history-preview').textContent, /3행.*2026-09-29 ~ 2026-10-08.*PBR\(배\)/);
  assert.ok(fragment.querySelector('#history-preview [data-nosnippet]'));
});

test('financial static pending keeps prepared annual records and renders skeletons only for delayed data',()=>{
  const {load}=presentationLoader();
  const {DetailSurface,prepareDetailAnalysis}=load('components/detail-surface.tsx');
  const prepared={
    ...props, metric:'per',
    security:{...security, per:'2', perState:'provided', perDate:'2026-10-08', availableMetrics:['per']},
  };
  const shell={...prepared, history:[], sourceHistory:[], initialAnalysis:prepareDetailAnalysis(prepared), historyPending:true};
  const render=overrides=>new JSDOM(renderToStaticMarkup(React.createElement(DetailSurface,{...shell,...overrides}))).window;
  const pending=render();
  try {
    const page=pending.document;
    assert.match(page.querySelector('#current-overview').textContent,/현재 PER2배/);
    assert.ok(page.querySelector('#chart-analysis [data-variant="per"]'));
    assert.ok(page.querySelector('#annual-data [data-testid="annual"]'));
    assert.match(page.querySelector('#indicators').textContent,/실제 관측 2개/, 'PER 0은 양수 배수 평균에서 제외');
    assert.match(page.querySelector('#indicators').textContent,/500.5배/);
    assert.equal(page.querySelector('#history-download button').disabled,true);
    assert.equal([...page.querySelectorAll('[role="status"]')].filter(node=>node.textContent.includes('이력 자료를 불러오는 중')).length,1);
  } finally { pending.close(); }

  const custom=render({initialAnalysis:undefined, search:{start:'2026-10-01'}});
  try {
    const page=custom.document;
    assert.ok(page.querySelector('#chart-analysis [data-custom-range]'));
    assert.ok(page.querySelector('#annual-data .annual[aria-hidden="true"]'));
    assert.equal(page.querySelector('#annual-data [data-testid="annual"]'),null);
  } finally { custom.close(); }

  const failed=render({historyError:'이력 자료를 불러오지 못했습니다.'});
  try {
    const page=failed.document;
    assert.match(page.querySelector('[role="alert"]').textContent,/다시 시도/);
    assert.equal(page.querySelector('#chart-analysis [data-variant="per"]'),null);
    assert.ok(page.querySelector('#annual-data [data-testid="annual"]'));
  } finally { failed.close(); }
});

test('static wrapper offers an inline benchmark and compact assets while standalone retains server rendering',async()=>{
  let assetReads=0;
  const assets={metrics:{pbr:'/pbr',bps:'/bps'},prices:'/prices'};
  const companyId='company-id', logoKey=`company-logos/${companyId}/0123456789abcdef0123.webp`;
  const context=presentationLoader({
    '@/lib/data/detail-snapshot':{getSecurityDetailSnapshot:async()=>({...props,security:{...security,companyId},priceHistory:props.prices,history:rows})},
    '@/lib/static-build/server':{isStaticBuild:()=>process.env.NEXT_OUTPUT_MODE==='export',
      getStaticCompanyLogoKeys:()=>new Map([[companyId,logoKey]]),
      getStaticDetailAssets:(kind,id)=>{assetReads++;assert.equal(kind,'security');assert.equal(id,security.securityId);return assets;}},
    '@/components/static-detail-client':{StaticDetailClient:()=>null},
  });
  const {RestoredSecurityDetail}=context.load('components/restored-detail-page.tsx');
  const priorMode=process.env.NEXT_OUTPUT_MODE, priorInline=process.env.STATIC_DETAIL_INLINE;
  try{
    process.env.NEXT_OUTPUT_MODE='export';process.env.STATIC_DETAIL_INLINE='1';
    const baseline=await RestoredSecurityDetail({code:security.securityId,metric:'pbr'});
    assert.equal(baseline.props.initial.sourceHistory.length,3);assert.equal(assetReads,0);
    delete process.env.STATIC_DETAIL_INLINE;
    const optimized=await RestoredSecurityDetail({code:security.securityId,metric:'pbr'});
    assert.deepEqual(optimized.props.initial.sourceHistory,[]);assert.equal(optimized.props.initial.initialAnalysis.summary.count,3);assert.deepEqual(optimized.props.assets,assets);assert.equal(assetReads,1);
    assert.equal(optimized.props.initial.logoKey,logoKey);
    const marketcap=await RestoredSecurityDetail({code:security.securityId,metric:'marketcap'});
    assert.equal(marketcap.type.name,'StaticDetailClient');assert.equal(marketcap.props.initial.metric,'marketcap');
    assert.deepEqual(marketcap.props.initial.prices,props.prices);assert.deepEqual(marketcap.props.assets,assets);assert.equal(assetReads,2);
    delete process.env.NEXT_OUTPUT_MODE;
    const standalone=await RestoredSecurityDetail({code:security.securityId,metric:'pbr'});
    assert.equal(standalone.type.name,'DetailSurface');assert.equal(standalone.props.sourceHistory.length,3);assert.equal(assetReads,2);
  }finally{
    if(priorMode===undefined)delete process.env.NEXT_OUTPUT_MODE;else process.env.NEXT_OUTPUT_MODE=priorMode;
    if(priorInline===undefined)delete process.env.STATIC_DETAIL_INLINE;else process.env.STATIC_DETAIL_INLINE=priorInline;
  }
});

test('static stock marketcap restores real multi-day price history without embedding it in the initial quote',async()=>{
  const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'http://localhost/security/KOSPI.000001/marketcap/'});
  const priceRows=[{date:'2026-10-01',close:'90',open:'85',high:'91',low:'84',rate:0,volume:'9007199254740993'},...props.prices];
  const sources={
    '/basic-cap':table(['date','marketcap'],[['2026-10-01','900'],['2026-10-08','1000']]),
    '/basic-prices':table(['date','close','open','high','low','rate','volume'],priceRows.map(row=>[row.date,row.close,row.open,row.high,row.low,row.rate,row.volume])),
  };
  const calls=[];
  const restore=replaceGlobals({window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true,
    fetch:async url=>{calls.push(url);return {ok:true,json:async()=>sources[url]};}});
  let mounted;
  try{
    const context=loader({
      'next/navigation':{useSearchParams:()=>new URLSearchParams('')},
      '@/components/detail-surface':{DetailSurface:value=>React.createElement('output',{'data-testid':'price-history'},JSON.stringify({prices:value.prices,pending:value.historyPending,metric:value.metric,rank:value.ranking.currentRank}))},
    });
    const {StaticDetailClient}=context('components/static-detail-client.tsx');
    const initial={...props,basic:false,metric:'marketcap',history:[],sourceHistory:[]};
    assert.equal(initial.prices.length,1);
    const {createRoot}=require('react-dom/client');
    mounted=createRoot(document.getElementById('root'));
    await React.act(async()=>mounted.render(React.createElement(StaticDetailClient,{initial,assets:{marketcap:'/basic-cap',prices:'/basic-prices'}})));
    const restored=JSON.parse(document.querySelector('[data-testid="price-history"]').textContent);
    assert.deepEqual(restored.prices,priceRows);assert.equal(restored.pending,false);assert.equal(restored.metric,'marketcap');assert.equal(restored.rank,1);
    assert.deepEqual(new Set(calls),new Set(['/basic-cap','/basic-prices']));
    assert.equal(initial.prices.length,1,'full price history remains in shared assets rather than initial page props');
  }finally{if(mounted)await React.act(async()=>mounted.unmount());restore();dom.window.close();}
});

test('static browser queries update filters and navigation without changing full-history CSV',async()=>{
  const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'http://localhost/security/KOSPI.000001/pbr?start=2026-10-01&end=2026-10-08'});
  const comparisonRows=[{date:'2025-10-08',pbr:'3',pbrState:'provided',bps:'4'},...rows];
  const comparisonPrices=[{date:'2025-10-08',close:'90'},...props.prices];
  const sources={
    '/pbr':table(['date','pbr','pbrState'],comparisonRows.map(row=>[row.date,row.pbr,row.pbrState])),
    '/bps':table(['date','bps'],comparisonRows.map(row=>[row.date,row.bps])),
    '/prices':table(['date','close'],comparisonPrices.map(row=>[row.date,row.close])),
  };
  const calls=[];
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const restore=replaceGlobals({window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true,fetch:async url=>{
    calls.push(url);await gate;return {ok:true,json:async()=>sources[url]};
  }});
  let mounted;
  try{
    const context=presentationLoader({'next/navigation':{
      useSearchParams:()=>new URLSearchParams(React.useSyncExternalStore(listener=>{window.addEventListener('popstate',listener);return()=>window.removeEventListener('popstate',listener);},()=>window.location.search,()=>'')),
    }});
    const surface=context.load('components/detail-surface.tsx');
    const {StaticDetailClient}=context.load('components/static-detail-client.tsx');
    const periods=[{periodId:'old',listingDate:'2020-01-01',delistingDate:'2024-09-30'},
      {periodId:'current',listingDate:'2024-10-01',delistingDate:null}];
    const input={...props,security:{...security,listingPeriods:periods,selectedPeriod:periods[1]}, sourceHistory:comparisonRows,
      history:comparisonRows.map(row=>({date:row.date,value:row.pbr,state:row.pbrState})),prices:comparisonPrices};
    const initial={...input,prices:props.prices,history:[],sourceHistory:[],initialAnalysis:surface.prepareDetailAnalysis(input)};
    const {createRoot}=require('react-dom/client');
    mounted=createRoot(document.getElementById('root'));
    const assets={metrics:{pbr:'/pbr',bps:'/bps'},prices:'/prices',listingMetricAvailability:[{periodId:'old',metrics:['pbr']},{periodId:'current',metrics:['pbr','bps']}]};
    await React.act(async()=>mounted.render(React.createElement(StaticDetailClient,{initial,assets})));
    const visibleRange=()=>document.querySelector('.investor-legacy-range')?.textContent;
    const average=()=>document.querySelector('#indicators').textContent;
    assert.match(visibleRange(),/2026-10-01 ~ 2026-10-08/);
    const bpsLink=document.querySelector('#detail-metric-navigation a[href*="/bps?"]');
    assert.match(bpsLink.getAttribute('href'),/start=2026-10-01&end=2026-10-08/);
    const referenceDate=()=>document.querySelector('[data-valuation-reference]')?.dataset.valuationReference;
    const priorDate=()=>document.querySelector('[data-prior-observation]')?.dataset.priorObservation;
    assert.equal(referenceDate(),'2025-10-08');
    assert.equal(priorDate(),'2026-10-01');
    assert.match(document.querySelector('[data-prior-observation]').textContent,/직전 제공값과 차이.+이전 값이 0/);
    assert.match(document.querySelector('[role="status"].sr-only').textContent,/이력 자료를 불러오는 중/);
    assert.ok(document.querySelector('#indicators [aria-hidden="true"]'));
    assert.ok(document.querySelector('#annual-data [aria-hidden="true"]'));
    assert.equal(document.querySelector('#history-download button').disabled,true);
    assert.equal(context.csv().data,undefined);

    const initialSearch=window.location.search;
    const replaceSearch=async search=>React.act(async()=>{window.history.replaceState({},'',search);window.dispatchEvent(new window.PopStateEvent('popstate'));});
    await replaceSearch('?period=old&start=2020-01-01');
    assert.equal(referenceDate(),undefined);
    assert.equal(priorDate(),undefined);
    assert.equal(document.querySelector('#history-download button').disabled,true);
    await replaceSearch(initialSearch);
    assert.equal(referenceDate(),'2025-10-08');
    assert.equal(document.querySelector('#history-download button').disabled,true);
    await React.act(async()=>{release();});

    assert.match(average(),/실제 관측 2개/);
    assert.doesNotMatch(document.querySelector('#indicators').textContent,/999/);
    assert.match(document.querySelector('#history-preview').textContent,/999/);
    assert.equal(document.querySelector('#history-preview').open,false);
    assert.deepEqual(context.csv().data.map(row=>[row.날짜,row['PBR(배)'],row['수정종가(원)']]),
      comparisonRows.map(row=>[row.date,row.pbr,comparisonPrices.find(price=>price.date===row.date)?.close ?? null]));
    const serialized=context.load('lib/csv/ranking.ts').serializeCsvRows(context.csv().data);
    assert.doesNotMatch(serialized,/9007199254740993/);assert.match(serialized,/2026-10-01,0,/);
    await React.act(async()=>{window.history.pushState({},'', '?start=2026-02-30&end=2026-10-08');window.dispatchEvent(new window.PopStateEvent('popstate'));});
    assert.match(document.querySelector('[role="alert"]').textContent,/시작일과 종료일/);
    assert.equal(context.csv().data.length,4);
    await React.act(async()=>{window.history.pushState({},'',window.location.pathname);window.dispatchEvent(new window.PopStateEvent('popstate'));});
    assert.equal(visibleRange(),undefined);
    assert.equal(document.querySelector('[role="alert"]'),null);assert.match(average(),/실제 관측 4개/);
    await React.act(async()=>new Promise(resolve=>{window.addEventListener('popstate',resolve,{once:true});window.history.back();}));
    assert.match(document.querySelector('[role="alert"]').textContent,/시작일과 종료일/);
    await React.act(async()=>new Promise(resolve=>{window.addEventListener('popstate',resolve,{once:true});window.history.back();}));
    assert.match(visibleRange(),/2026-10-01 ~ 2026-10-08/);assert.match(average(),/실제 관측 2개/);
    await React.act(async()=>new Promise(resolve=>{window.addEventListener('popstate',resolve,{once:true});window.history.forward();}));
    assert.match(document.querySelector('[role="alert"]').textContent,/시작일과 종료일/);
    assert.equal(calls.length,3,'date navigation reuses the same immutable assets');
  }finally{if(mounted)await React.act(async()=>mounted.unmount());restore();dom.window.close();}
});

test('one-observation company comparisons restore exact member values and missing coverage from shared aggregate history',()=>{
  const context=presentationLoader();
  const {restoreStaticCompanyHistory}=context.load('components/static-detail-client.tsx');
  const company={companyId:'company-one',securities:[{securityId:'one',name:'One',ticker:'ONE',marketcapHistory:[]},{securityId:'two',name:'Two',ticker:'TWO',marketcapHistory:[]}],aggregatedHistory:[],registeredHistory:[]};
  const observation={date:'2026-10-08',totalMarketcap:'9007199254740993',securitiesBreakdown:{one:'9007199254740993',two:null},observedCount:1,targetCount:2,observedSecurityIds:['one'],partial:true};
  const restored=restoreStaticCompanyHistory(company,[observation]);
  assert.equal(restored.securities[0].marketcapHistory[0].marketcap,'9007199254740993');assert.deepEqual(restored.securities[1].marketcapHistory,[]);
  const {DetailCompanyHistoryObservation}=context.load('components/detail-company-history-observation.tsx');
  const html=renderToStaticMarkup(React.createElement(DetailCompanyHistoryObservation,{data:restored,observation,count:1,selectedSecurityId:'two'}));
  assert.match(html,/9,007,199,254,740,993원/);assert.match(html,/선택한 종목의 이력이 이 날짜에 등록되어 있지 않습니다/);assert.match(html,/1\/2개 종목 관측/);
});

test('compact static props retain current metric fields, comparison summaries and navigation across detailed views',()=>{
  const context=presentationLoader({'@/lib/data/detail-snapshot':{}});
  const {compactDetailProps}=context.load('components/restored-detail-page.tsx');
  const {DetailSurface}=context.load('components/detail-surface.tsx');
  const corporation={companyId:'company-one',name:'Example Corporation',korName:'예시기업',logo:null,industry:'제조업',establishedDate:'2000-01-01',homepage:'https://example.com',resultSourceRef:'unused-source-reference'};
  const values={marketcap:'9007199254740993',per:'10',pbr:'2',bps:'0',eps:'-5',div:'1',dps:'100'};
  const fields=Object.fromEntries(Object.entries(values).flatMap(([metric,value])=>[[metric,value],[`${metric}State`,'provided'],[`${metric}Date`,'2026-10-08']]));
  const member={...security,...fields,company:corporation,availableMetrics:Object.keys(values),dpsRanking:{rank:150,date:'2026-10-08'},prices:props.prices,marketcaps:[{date:'2026-10-08',marketcap:values.marketcap}]};
  const company={company:corporation,companyId:'company-one',routeCode:'KOSPI.000001',companyName:corporation.name,companyKorName:corporation.korName,state:'published',publication,totalMarketcap:values.marketcap,totalMarketcapDate:'2026-10-08',marketcapCompleteness:'complete',compositionComplete:true,compositionReason:null,compositionObservedCount:1,compositionTargetCount:1,securities:[{...member,marketcapDate:'2026-10-08',percentage:100,marketcapHistory:member.marketcaps}],aggregatedHistory:[],registeredHistory:[],resultSourceRef:'unused-company-source'};
  for(const metric of Object.keys(values)){
    const input={...props,metric,security:member,company,companySecs:[member]};
    const compact=compactDetailProps(input);
    assert.equal(compact.security[metric],values[metric]);
    assert.equal(compact.security[`${metric}State`],'provided');
    assert.equal(compact.security[`${metric}Date`],'2026-10-08');
    assert.equal(compact.companySecs[0][metric],values[metric]);
    assert.deepEqual(compact.companySecs[0].dpsRanking, member.dpsRanking);
    assert.deepEqual(compact.companySecs[0].availableMetrics,Object.keys(values));
    assert.doesNotMatch(JSON.stringify(compact),/unused-source-reference|unused-company-source/);
  }
  for(const companyPage of [false,true]){
    const input={...props,basic:companyPage,metric:'marketcap',companyPage,security:member,company,companySecs:[member]};
    const markup=variant=>new JSDOM(renderToStaticMarkup(React.createElement(DetailSurface,variant)));
    const full=markup(input), compact=markup(compactDetailProps(input));
    for (const selector of ['#detail-metric-navigation','#current-overview']) {
      assert.equal(compact.window.document.querySelector(selector).outerHTML,full.window.document.querySelector(selector).outerHTML);
    }
    full.window.close();compact.window.close();

    const detail={...input,basic:false,history:[{date:publication.asOf,value:values.marketcap}],sourceHistory:member.marketcaps};
    const {prepareDetailAnalysis}=context.load('components/detail-surface.tsx');
    const ready=markup(detail);
    const pending=markup({...compactDetailProps(detail), initialAnalysis:prepareDetailAnalysis(detail), historyPending:true});
    try {
      const page=pending.window.document;
      assert.equal(page.querySelector('#current-overview').outerHTML,ready.window.document.querySelector('#current-overview').outerHTML);
      const scope=companyPage?'company':'security';
      assert.ok(page.querySelector(`#chart-analysis [data-chart="marketcap"][data-marketcap-scope="${scope}"]`));
      assert.ok(page.querySelector(`#annual-data .annual[data-marketcap-scope="${scope}"]`));
      assert.equal(page.querySelector('#annual-data [data-testid="annual"]'),null);
      assert.equal(page.querySelectorAll('#annual-prices .responsiveAnnual .annualDate').length,6);
      assert.equal(page.querySelector('#history-download button').disabled,true);
    } finally {
      ready.window.close();pending.window.close();
    }
  }
});

test('a static fragment follows single-file history layout changes until the reader scrolls', async t => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/security/KOSPI.000001/pbr/#price-history' });
  const { window } = dom;
  const frames = new Map();
  const observed = new Map();
  const jumps = [];
  let frame = 0;
  window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.target = target; observed.set(target, this.callback); }
    disconnect() { observed.delete(this.target); }
  };
  window.HTMLElement.prototype.scrollIntoView = function () { jumps.push(this.id); };
  t.mock.method(performance, 'getEntriesByType', name => name === 'navigation' ? [{ type: 'navigate' }] : []);
  const restore = replaceGlobals({ window, document: window.document, location: window.location, IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: window.ResizeObserver, requestAnimationFrame: fn => { frames.set(++frame, fn); return frame; },
    cancelAnimationFrame: id => frames.delete(id) });
  const { createRoot } = require('react-dom/client');
  const root = createRoot(document.getElementById('root'));
  try {
    const context = presentationLoader({
      'next/navigation': { useSearchParams: () => new URLSearchParams() },
      '@/components/site-document-link': { ...loader()('components/site-document-link.tsx'), usesStaticDocuments: true },
    });
    const { DetailSurface, prepareDetailAnalysis } = context.load('components/detail-surface.tsx');
    const initial = { ...props, history: [], sourceHistory: [], prices: [], historyPending: true,
      initialAnalysis: prepareDetailAnalysis(props) };
    await React.act(async () => root.render(React.createElement(DetailSurface, initial)));
    const content = document.getElementById('price-history').parentElement;
    const flush = () => {
      const callbacks = [...frames.values()];
      frames.clear();
      for (const callback of callbacks) callback(0);
    };
    assert.ok(observed.has(content));
    await React.act(async () => root.render(React.createElement(DetailSurface, props)));
    observed.get(content)();
    flush();
    assert.deepEqual(jumps, ['price-history']);
    observed.get(content)();
    window.dispatchEvent(new window.Event('wheel'));
    flush();
    assert.equal(observed.has(content), false);
    assert.deepEqual(jumps, ['price-history'], 'manual scrolling cancels even a queued correction');
  } finally {
    await React.act(async () => root.unmount());
    restore();
    window.close();
  }
});

test('direct annual links request the full history without scrolling through the first chart', async () => {
  const dom = new JSDOM('<div id="root"></div>', {url:'http://localhost/security/KOSPI.000001/pbr/#annual-data'});
  const observed = new Map();
  dom.window.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.target = target; observed.set(target, this.callback); }
    disconnect() { observed.delete(this.target); }
  };
  const restore = replaceGlobals({window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true,
    requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{}});
  const requests = [];
  const deferredHistory = {
    request:()=>requests.push('metric'), pricesPending:true, requestPrices:()=>requests.push('prices'),
  };
  const {createRoot} = require('react-dom/client');
  const root = createRoot(document.getElementById('root'));
  try {
    const context = presentationLoader({'next/navigation':{useSearchParams:()=>new URLSearchParams()}});
    const {DetailSurface, prepareDetailAnalysis} = context.load('components/detail-surface.tsx');
    const initial = {...props,history:[],sourceHistory:[],prices:[],historyPending:true,
      initialAnalysis:prepareDetailAnalysis(props),deferredHistory};
    await React.act(async () => root.render(React.createElement(DetailSurface, initial)));
    const annual = document.getElementById('annual-data');
    assert.ok(observed.has(annual));
    observed.get(annual)([{isIntersecting:false}]);
    assert.deepEqual(requests, []);
    observed.get(annual)([{isIntersecting:true}]);
    assert.deepEqual(requests, ['metric','prices']);
    assert.equal(observed.has(annual),false);
    await React.act(async () => root.render(React.createElement(DetailSurface, props)));
    assert.equal(observed.size,0);
  } finally {
    await React.act(async () => root.unmount());
    restore();
    dom.window.close();
  }
});

test('metric navigation remounts page state and reuses shared prices and previously visited immutable assets',async()=>{
  const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'http://localhost/security/KOSPI.000001/pbr'});
  const sources={
    '/pbr':table(['date','pbr','pbrState'],rows.map(row=>[row.date,row.pbr,row.pbrState])),
    '/bps':table(['date','bps'],rows.map(row=>[row.date,row.bps])),
    '/per':table(['date','per','perState'],[['2026-10-01','10','provided'],['2026-10-08','20','provided']]),
    '/eps':table(['date','eps'],[['2026-10-01','0'],['2026-10-08','-9007199254740993']]),
    '/prices':table(['date','close'],[['2026-10-08','100']]),
  };
  const calls=[];
  const restore=replaceGlobals({window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true,fetch:async url=>{calls.push(url);return {ok:true,json:async()=>sources[url]};}});
  let mounted;
  try{
    const context=presentationLoader({'next/navigation':{useSearchParams:()=>new URLSearchParams('')}});
    const {prepareDetailAnalysis}=context.load('components/detail-surface.tsx');
    const {StaticDetailClient}=context.load('components/static-detail-client.tsx');
    const initial={...props,history:[],sourceHistory:[],initialAnalysis:prepareDetailAnalysis(props)};
    const assets={metrics:{pbr:'/pbr',bps:'/bps',per:'/per',eps:'/eps'},prices:'/prices'};
    const {createRoot}=require('react-dom/client');mounted=createRoot(document.getElementById('root'));
    await React.act(async()=>mounted.render(React.createElement(StaticDetailClient,{key:'pbr',initial,assets})));
    assert.equal(context.csv().data.length,3);
    const perInitial={...initial,metric:'per',security:{...security,per:'20',perDate:'2026-10-08',perState:'provided'},initialAnalysis:undefined};
    await React.act(async()=>mounted.render(React.createElement(StaticDetailClient,{key:'per',initial:perInitial,assets})));
    assert.deepEqual(context.csv().data.map(row=>[row['PER(배)'],row['수정종가(원)']]),[['10',null],['20','100']]);
    assert.match(document.querySelector('#indicators').textContent,/실제 관측 2개/);
    await React.act(async()=>mounted.render(React.createElement(StaticDetailClient,{key:'pbr',initial,assets})));
    assert.deepEqual(context.csv().data.map(row=>row['PBR(배)']),['999','0','2']);
    assert.deepEqual(calls,['/pbr','/prices','/bps','/per','/eps']);
  }finally{if(mounted)await React.act(async()=>mounted.unmount());restore();dom.window.close();}
});

test('frozen history partitions retain exact older rows, share unchanged bytes, and accept private gzip data', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { gzipSync } = require('node:zlib');
  const { createStaticAssetWriter } = require('../scripts/static-asset-writer.cjs');
  const { augmentDetailHistoryPacks, INDEX } = require('../scripts/prepare-static-detail-history-packs.cjs');
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-history-pack-test.'));
  try {
    const source = path.join(scratch, 'frozen');
    fs.mkdirSync(path.join(source, 'data/security'), { recursive: true });
    fs.writeFileSync(path.join(source, 'data/security/security.json.gz'), gzipSync('{"securityId":"security"}'));
    const writer = createStaticAssetWriter(path.join(source, 'assets'));
    const prices = table(['date', 'open', 'high', 'low', 'close', 'volume'], [
      ['2025-12-30', '8', '9', '7', '8', '9007199254740993'],
      ['2026-01-02', null, null, null, null, null],
      ['2026-03-01', '0', '0', '0', '0', '0'],
    ]);
    const priceUrl = writer.write(prices);
    const valueUrl = writer.write(table(['date', 'div', 'divState'], [['2026-01-02', '0', 'provided']]));
    fs.writeFileSync(path.join(source, 'manifest.json'), JSON.stringify({
      assets: writer.assets, sourcePublications: { 'security_latest/krx-all': { asOf: '2026-10-08', revision: '52' } },
    }));
    const first = augmentDetailHistoryPacks({ input: source, output: path.join(scratch, 'augmented') });
    const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
    const index = read(path.join(first, INDEX));
    assert.equal(index[valueUrl].current, valueUrl);
    assert.equal(index[valueUrl].archive, undefined);
    const split = index[priceUrl];
    assert.equal(split.currentStart, '2026-01-01');
    assert.deepEqual(read(path.join(first, 'assets', split.archive)).rows, prices.rows.slice(0,1));
    assert.deepEqual(read(path.join(first, 'assets', split.current)).rows, prices.rows.slice(1));
    assert.ok(fs.existsSync(path.join(first, 'data/security/security.json.gz')));
    assert.equal(fs.existsSync(path.join(source, INDEX)), false);
    const second = augmentDetailHistoryPacks({ input: source, output: path.join(scratch, 'reused'), previous: first });
    assert.deepEqual(read(path.join(second, INDEX)), index);
    assert.equal(fs.statSync(path.join(first, 'assets', split.archive)).ino, fs.statSync(path.join(second, 'assets', split.archive)).ino);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test('paired packs share fetches across financial siblings without adding dates or exposing later observations', async () => {
  const { createHistoryPackIndex, pairKey } = require('../scripts/prepare-static-detail-history-packs.cjs');
  const primary = table(['date', 'per', 'perState'], [
    ['2025-12-30', '20.00', 'provided'], ['2026-01-02', null, 'source_missing'], ['2026-11-04', '123.45', 'provided'],
  ]);
  const secondary = table(['date', 'eps', 'epsState'], [
    ['2025-12-30', '9007199254740993', 'provided'], ['2026-02-01', '0', 'provided'],
  ]);
  const tables = {};
  let counter = 0;
  const index = createHistoryPackIndex({ cutoff: '2026-10-08', writer: {
    write(value) { const url = '/test-pack-' + (++counter); tables[url] = value; return url; },
  } });
  const pack = index.addPair('/per', 'per', '/eps', 'eps', url => url === '/per' ? primary : secondary);
  assert.equal(index.entries[pairKey('/eps', '/per')], pack);
  assert.deepEqual(pack.archiveDates, ['2025-12-30', '2025-12-30']);
  assert.deepEqual(pack.currentDates, ['2026-01-02', '2026-02-01']);
  const requests = [];
  const restore = replaceGlobals({ fetch: async url => { requests.push(url); return { ok: true, json: async () => tables[url] }; } });
  try {
    const { loadStaticDetailData, loadYearlyHistory } = loader()('lib/static-data.ts');
    const gap = await loadYearlyHistory(pack, { start: '2026-05-01', end: '2026-09-01' });
    assert.deepEqual(gap, []);
    assert.deepEqual(requests, []);
    const batch = { yearly: { metrics: { per: pack, eps: pack } } };
    const [per, eps] = await Promise.all([
      loadStaticDetailData(batch, 'per', false, false),
      loadStaticDetailData(batch, 'eps', false, false),
    ]);
    assert.deepEqual(requests, [pack.archive, pack.current]);
    assert.deepEqual(per.sourceHistory.map(({ date, per, perState, eps }) => [date, per, perState, eps]), [
      ['2025-12-30', '20.00', 'provided', '9007199254740993'], ['2026-01-02', null, 'source_missing', null],
    ]);
    assert.deepEqual(eps.sourceHistory.map(({ date, eps }) => [date, eps]), [['2025-12-30', '9007199254740993'], ['2026-02-01', '0']]);
  } finally { restore(); }
});

test('ended listing keeps immutable chart and CSV history across publication years', async () => {
  const { createHash } = require('node:crypto');
  const { createHistoryPackIndex } = require('../scripts/prepare-static-detail-history-packs.cjs');
  const { archivedSecurityThrough } = loader()('lib/static-build/archived-detail.ts');
  const { loadYearlyHistory } = loader()('lib/static-data.ts');
  const selectedPeriod = { periodId: 'final', listingDate: '2026-01-02', delistingDate: '2026-10-08' };
  const tables = new Map();
  const source = table(['date', 'div', 'divState'], [
    ['2025-12-30', '2', 'provided'], ['2026-04-02', null, 'source_missing'],
    ['2026-10-07', '0', 'provided'], ['2026-10-08', '9', 'provided'],
  ]);
  const writer = { write(value) {
    const url = '/history/' + createHash('sha256').update(JSON.stringify(value)).digest('hex');
    tables.set(url, value);
    return url;
  } };
  const build = cutoff => {
    const through = archivedSecurityThrough({ selectedPeriod }, cutoff, ['2026-10-08']);
    return createHistoryPackIndex({ cutoff, writer }).add('div', source, { original: null, through });
  };
  const prior = build('2026-10-09');
  const latest = build('2027-01-04');
  assert.deepEqual(latest, prior);
  assert.equal(latest.latestDate, '2026-10-07');
  assert.equal(latest.currentStart, '2026-01-01');
  assert.equal(archivedSecurityThrough({ selectedPeriod: { ...selectedPeriod, delistingDate: null }, delistingDate: '2026-10-08' }, '2027-01-04', []), undefined);
  assert.equal(archivedSecurityThrough({ delistingDate: '2026-10-08' }, '2027-01-04', ['2026-10-08']), undefined);
  const restore = replaceGlobals({ fetch: async url => ({ ok: true, json: async () => tables.get(url) }) });
  try {
    const rows = async window => (await loadYearlyHistory(latest, window)).map(({ date, div, divState }) => [date, div, divState]);
    assert.deepEqual(await rows({ start: selectedPeriod.listingDate, end: '2026-10-07' }), source.rows.slice(1, 3));
    assert.deepEqual(await rows({ end: '2025-12-31' }), source.rows.slice(0, 1));
    assert.deepEqual(await rows({ start: '2026-10-08' }), []);
  } finally { restore(); }
});
