const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const {JSDOM} = require('jsdom');
const {loader, renderToStaticMarkup} = require('./helpers/detail-presentation-loader.cjs');
const {createBusinessPageLoader} = require('./helpers/business-page-loader.cjs');
const {companySearchAnswer} = createBusinessPageLoader().load('lib/detail-search.ts');
const {siteOrigin} = require('../config/site-origin.cjs');

const company = {companyId:'samsung',routeCode:'KOSPI.005930',companyName:'Samsung',companyKorName:'삼성전자',
  state:'published',totalMarketcap:'549000000000000',totalMarketcapDate:'2026-10-08',company:{name:'Samsung'},
  publication:{scopeKey:'krx-all',asOf:'2026-10-08'},marketcapCompleteness:'complete',compositionComplete:true,
  rankingState:'included',marketcapRank:1,securities:[{korName:'삼성전자'}],aggregatedHistory:[],registeredHistory:[]};
const answer=companySearchAnswer({company,history:[{date:company.totalMarketcapDate,totalMarketcap:company.totalMarketcap}]});
const initial = {company,answer,security:null,companySecs:[],ranking:{currentRank:1},neighbors:[],companyPage:true,
  metric:'marketcap',basic:true,search:{start:'2026-01-01',end:'2026-10-08'},
  history:[{date:'2026-10-08',value:'549000000000000'}],sourceHistory:[],prices:[]};

function replaceGlobals(values) {
  const prior = new Map(Object.keys(values).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for (const [key,value] of Object.entries(values)) Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  return () => {for(const [key,descriptor] of prior) if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];};
}

function browserHarness(url, extra = {}) {
  const dom = new JSDOM(`<!doctype html><head>
    <link rel="canonical" href="${siteOrigin}/company/KOSPI.005930/">
    <meta name="description"><meta property="og:url"><meta property="og:title"><meta property="og:description">
    <meta name="twitter:title"><meta name="twitter:description">
    </head><body><div id="root"></div></body>`,{url});
  const restore = replaceGlobals({window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});
  const nativePush = window.history.pushState.bind(window.history);
  // The installed Next router patches native history to notify its pathname/query hooks.
  window.history.pushState = (...args) => {nativePush(...args);window.dispatchEvent(new window.Event('next-history'));};
  const subscribe = listener => {
    window.addEventListener('popstate',listener);window.addEventListener('next-history',listener);
    return () => {window.removeEventListener('popstate',listener);window.removeEventListener('next-history',listener);};
  };
  let Tabs, latest;
  const load = loader({
    'next/navigation':{
      usePathname:()=>React.useSyncExternalStore(subscribe,()=>window.location.pathname,()=>new URL(url).pathname),
      useSearchParams:()=>new URLSearchParams(React.useSyncExternalStore(subscribe,()=>window.location.search,()=>new URL(url).search)),
    },
    'next/link':({children,prefetch,onNavigate,...props})=>{
      void prefetch;
      return React.createElement('a',{...props,onClick:event=>{
        if (event.button===0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
          onNavigate?.({preventDefault:()=>event.preventDefault()});
        }
      }},children);
    },
    '@/components/detail-surface':{DetailSurface:props=>{
      latest=props;
      return React.createElement('main',null,
        React.createElement('header',{'data-testid':'shared-header'},props.company.companyKorName),
        React.createElement(Tabs,{company:props.company,start:props.search.start,end:props.search.end}),
        React.createElement('section',{'data-testid':'view'},props.basic?'기업 정보 표':'기업 합산 시총 추이'),
        React.createElement('output',{'data-testid':'search'},JSON.stringify(props.search)));
    }},
    ...extra,
  });
  Tabs = load('components/company-financial-tabs.tsx').CompanyFinancialTabs;
  const {createRoot} = require('react-dom/client');
  const root = createRoot(document.getElementById('root'));
  return {load,root,latest:()=>latest,close:async()=>{await React.act(async()=>root.unmount());restore();dom.window.close();}};
}

test('company tabs keep the header and snapshot while URLs, ranges, title and back/forward stay in sync',async()=>{
  const harness = browserHarness('http://localhost/company/KOSPI.005930/?start=2026-01-01&end=2026-10-08');
  try {
    const {CompanyDetailClient} = harness.load('components/company-detail-client.tsx');
    await React.act(async()=>harness.root.render(React.createElement(CompanyDetailClient,initial)));
    const header = document.querySelector('[data-testid="shared-header"]');
    const links = [...document.querySelectorAll('nav a')];
    assert.equal(links.length,2);
    assert.equal(links[1].getAttribute('href'),'/company/KOSPI.005930/marketcap?start=2026-01-01&end=2026-10-08');
    await React.act(async()=>links[1].click());
    assert.equal(window.location.pathname,'/company/KOSPI.005930/marketcap');
    assert.equal(document.querySelector('[data-testid="shared-header"]'),header);
    assert.equal(document.querySelector('[data-testid="view"]').textContent,'기업 합산 시총 추이');
    assert.equal(harness.latest().history,initial.history);
    assert.equal(document.querySelector('nav').dataset.activeTab,'marketcap');
    function checkMetadata(title, path, descriptionPattern) {
      assert.equal(document.title, title + ' - 천하제일 단타대회');
      assert.equal(document.querySelector('link[rel="canonical"]').href, siteOrigin + path);
      assert.equal(document.querySelector('meta[property="og:url"]').content, siteOrigin + path);
      const description = document.querySelector('meta[name="description"]').content;
      assert.match(description, descriptionPattern);
      for (const field of ['title','description']) {
        const expected = field === 'title' ? title : description;
        assert.equal(document.querySelector(`meta[property="og:${field}"]`).content, expected);
        assert.equal(document.querySelector(`meta[name="twitter:${field}"]`).content, expected);
      }
    }
    checkMetadata('삼성전자 기업 합산 시가총액', '/company/KOSPI.005930/marketcap/', /549조 원.*1위.*전체 이력 CSV.*비중과 연도별 시총/);
    const historyLength=window.history.length;
    await React.act(async()=>document.querySelector('nav a[aria-current="page"]').click());
    assert.equal(window.history.length,historyLength,'clicking the current tab does not duplicate history');
    await React.act(async()=>new Promise(resolve=>{window.addEventListener('popstate',resolve,{once:true});window.history.back();}));
    assert.equal(document.querySelector('[data-testid="view"]').textContent,'기업 정보 표');
    checkMetadata('삼성전자 기업 개요', '/company/KOSPI.005930/', /549조 원.*1위.*비교표 CSV/);
    assert.equal(document.querySelector('[data-testid="shared-header"]'),header);
    await React.act(async()=>new Promise(resolve=>{window.addEventListener('popstate',resolve,{once:true});window.history.forward();}));
    assert.equal(document.querySelector('[data-testid="view"]').textContent,'기업 합산 시총 추이');
    await React.act(async()=>window.history.pushState(null,'','?start=2026-09-01&end=2026-10-01'));
    assert.deepEqual(harness.latest().search,{start:'2026-09-01',end:'2026-10-01'});
    await React.act(async()=>document.querySelector('nav a').click());
    assert.equal(window.location.search,'?start=2026-09-01&end=2026-10-01');
    assert.equal(document.querySelector('nav').dataset.activeTab,'info');
    assert.match(document.title,/삼성전자 기업 개요/);
  } finally {await harness.close();}
});

test('company tab links remain native link destinations for modified clicks',async()=>{
  const harness=browserHarness('http://localhost/company/KOSPI.005930/');
  try {
    const {CompanyDetailClient}=harness.load('components/company-detail-client.tsx');
    await React.act(async()=>harness.root.render(React.createElement(CompanyDetailClient,{...initial,search:{}})));
    const target=document.querySelectorAll('nav a')[1];
    let intercepted;
    target.addEventListener('click',event=>{intercepted=event.defaultPrevented;event.preventDefault();});
    await React.act(async()=>target.dispatchEvent(new window.MouseEvent('click',{bubbles:true,cancelable:true,metaKey:true})));
    assert.equal(intercepted,false);
    assert.equal(window.location.pathname,'/company/KOSPI.005930/');
    assert.equal(target.getAttribute('href'),'/company/KOSPI.005930/marketcap');
  } finally {await harness.close();}
});

test('static company tab changes keep pending or loaded shared assets and never restart the request',async()=>{
  const calls=[];
  let resolveData;
  const pending=new Promise(resolve=>{resolveData=resolve;});
  const harness=browserHarness('http://localhost/company/KOSPI.005930/',{
    '@/lib/static-data':{loadStaticDetailData:(...args)=>{calls.push(args);return pending;}},
  });
  try {
    const {StaticDetailClient}=harness.load('components/static-detail-client.tsx');
    const assets={company:'/company-history',prices:'/prices'};
    await React.act(async()=>harness.root.render(React.createElement(StaticDetailClient,{initial:{...initial,search:{}},assets})));
    const header=document.querySelector('[data-testid="shared-header"]');
    assert.equal(calls.length,1);assert.equal(harness.latest().historyPending,true);
    await React.act(async()=>document.querySelectorAll('nav a')[1].click());
    assert.equal(harness.latest().basic,false);assert.equal(calls.length,1);
    assert.equal(document.querySelector('[data-testid="shared-header"]'),header);
    const rows=[{date:'2026-10-08',totalMarketcap:'549000000000000',securitiesBreakdown:{}}];
    await React.act(async()=>resolveData({companyHistory:rows,sourceHistory:rows,prices:[]}));
    assert.equal(harness.latest().historyPending,false);
    assert.equal(harness.latest().history[0].value,'549000000000000');
    await React.act(async()=>document.querySelector('nav a').click());
    await React.act(async()=>document.querySelectorAll('nav a')[1].click());
    assert.equal(calls.length,1);
    assert.equal(document.querySelector('[data-testid="shared-header"]'),header);
  } finally {await harness.close();}
});

test('first-entry company loading reserves the actual member table and navigation',()=>{
  const {CompanyDetailLoading}=loader()('components/company-detail-loading.tsx');
  const dom=new JSDOM(renderToStaticMarkup(React.createElement(CompanyDetailLoading)));
  try {
    assert.equal(dom.window.document.querySelectorAll('[data-company-record="securities"] [data-row]:not([data-row="header"])').length,2);
    assert.match(dom.window.document.querySelector('[role="status"]').textContent,/기업 정보를/);
  } finally {dom.window.close();}
});
