const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { JSDOM } = require('jsdom');
const { createBusinessPageLoader } = require('./helpers/business-page-loader.cjs');

test('real ranking downloader validates pinned revision and scope before saving, including zero-member exports', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/per' });
  const saved = new Map();
  const globals = { window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key, value] of Object.entries(globals)) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  const files = []; const requests = []; const blobs = [];
  let response;
  t.mock.method(globalThis, 'fetch', async (url, options) => { requests.push({ url, options }); return response; });
  t.mock.method(URL, 'createObjectURL', blob => { blobs.push(blob); return 'blob:test-export'; });
  t.mock.method(URL, 'revokeObjectURL', () => {});
  const nativeClick = dom.window.HTMLAnchorElement.prototype.click;
  t.mock.method(dom.window.HTMLAnchorElement.prototype, 'click', function () {
    if (this.download && this.href.startsWith('blob:')) files.push({ name: this.download, href: this.href });
    else nativeClick.call(this);
  });
  let mounted;
  const loader = createBusinessPageLoader();
  const { CsvDownloadButton } = loader.load('components/CsvDownloadButton.tsx');
  const csv = loader.load('lib/csv/ranking.ts');
  const basis = { scope: 'security', metric: 'per', scopeKey: 'kospi', rankDate: '2026-10-06', referenceDate: '2026-10-06',
    generatedAt: '2026-10-06T08:00:00Z', revision: '9007199254740993', calculationId: 'calc-export' };
  const row = { currentRank: 1, priorRank: 3, companyId: 'company-1', securityId: 'security-1', name: '기업',
    ticker: '005930', exchange: 'KOSPI', type: '보통주', value: '9007199254740993', close:'87100', metricDate: '2026-10-06' };
  const valid = (overrides = {}) => {
    const meta = { ...basis, totalCount: 1, ...overrides };
    const headers = { 'X-Ranking-Scope': meta.scope, 'X-Ranking-Metric': meta.metric, 'X-Ranking-Scope-Key': meta.scopeKey,
      'X-Ranking-Reference-Date': meta.referenceDate, 'X-Ranking-Generated-At': meta.generatedAt,
      'X-Ranking-Revision': meta.revision, 'X-Ranking-Calculation-Id': meta.calculationId, 'X-Ranking-Row-Count': String(meta.totalCount) };
    return new Response(csv.serializeRankingCsv({ rows:[row], ...meta }), {headers});
  };
  let key = 0;
  async function activate(nextResponse) {
    response = nextResponse;
    await React.act(async () => mounted.render(React.createElement(CsvDownloadButton, { key: ++key,
      scope: 'security', metric: 'per', scopeKey: 'kospi', revision: basis.revision, refreshHref: '/per?scope=kospi' })));
    const link = document.querySelector('a[href^="/ranking-data/"]');
    assert.equal(link.textContent, '전체 순위 CSV');
    assert.equal(document.querySelector('[role="status"]').textContent, '');
    assert.doesNotMatch(document.body.textContent, /전체 순위 · 엑셀에서 열 수 있어요/);
    await React.act(async () => link.click());
  }
  try {
    const { createRoot } = require('react-dom/client');
    mounted = createRoot(document.getElementById('root'));
    await activate(valid());
    assert.deepEqual(requests[0], { url: '/ranking-data/securities-per.csv?revision=9007199254740993&scope=kospi', options: { cache: 'no-store' } });
    assert.equal(files.length, 1); assert.equal(files[0].name, 'per-securities-2026-10-06.csv');
    assert.match(await blobs[0].text(), /9007199254740993,87100/);
    assert.match(document.body.textContent, /다운로드 시작 · 전체 1행/);

    await activate(new Response('changed', { status: 409 }));
    assert.equal(files.length, 1); assert.match(document.body.textContent, /자료가 갱신되었습니다/);
    assert.ok(document.querySelector('a[href="/per?scope=kospi"]'));
    await activate(new Response('unpublished', { status: 404 }));
    assert.equal(files.length, 1); assert.match(document.body.textContent, /아직 공개되지 않아/);
    assert.equal(document.querySelector('a[href="/per?scope=kospi"]'), null);

    await activate(valid({ scopeKey: 'kosdaq' }));
    assert.equal(files.length, 1); assert.match(document.body.textContent, /내려받지 못했어요/);
    await activate(valid({ revision: '9007199254740994' }));
    assert.equal(files.length, 1); assert.match(document.body.textContent, /화면과 파일의 자료가 다릅니다/);
    assert.ok(document.querySelector('a[href="/per?scope=kospi"]'));

    const zero = csv.serializeRankingCsv({ ...basis, rows:[], totalCount:0 });
    await activate(valid({ rows: [], totalCount: 0 }));
    assert.equal(files.length, 2); assert.match(document.body.textContent, /다운로드 시작 · 전체 0행/);
    assert.equal((await blobs[1].text()).split('\n').length, 1);
    await activate(new Response(zero));
    assert.equal(files.length, 2); assert.match(document.body.textContent, /내려받지 못했어요/);
  } finally {
    if (mounted) await React.act(async () => mounted.unmount());
    dom.window.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
