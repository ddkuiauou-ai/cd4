const test = require('node:test');
const assert = require('node:assert/strict');
const {loadFor, documentFor, primaryDetailProps, publication} = require('./helpers/detail-surface.cjs');

const load = loadFor('/security/KOSDAQ.179880/per');
const {isShortHistory} = load('lib/detail-reading.ts');
const {DetailSurface} = load('components/detail-surface.tsx');

test('short history checks linked prices, calendar boundaries and legacy 3M routes', () => {
  const end = '2024-02-29';
  assert.equal(isShortHistory(end,'all',undefined,'2023-03-01'), true);
  assert.equal(isShortHistory(end,'5Y','2023-03-01','2023-02-28'), false);
  assert.equal(isShortHistory(end,'3M','2023-03-01'), false);
  assert.equal(isShortHistory(end,'3M','2024-02-29'), true);
  assert.equal(isShortHistory(end,'all',undefined), false);
});

const recent = [
  {date:'2026-10-07', close:'17470', marketcap:'174700000', per:'39', pbr:'2.2', eps:'448', bps:'7955', dps:'0', div:'0'},
  {date:publication.asOf, close:'15010', marketcap:'150100000', per:'33.5', pbr:'1.89', eps:'448', bps:'7955', dps:'0', div:'0'},
];

function render(metric, changes = {}) {
  const history = recent.map(row => ({ date: row.date, value: row[metric] }));
  const props = primaryDetailProps({metric, sourceHistory:recent, prices:recent, history, ...changes});
  Object.assign(props.security, {[metric]:recent[1][metric],[metric+'Date']:publication.asOf,[metric+'State']:'provided'});
  return documentFor(DetailSurface,props);
}

test('two sessions produce one actual span for all seven metrics without fictitious long-term comparisons', () => {
  for (const metric of ['marketcap','per','pbr','eps','bps','dps','div']) {
    const view = render(metric);
    try {
      const period = view.document.getElementById('period-comparison');
      assert.match(period.textContent, /전체 기록 · 2거래일/,metric);
      assert.doesNotMatch(period.textContent,/중앙값|평소/);
      assert.equal(period.querySelector('[aria-label="분석 기간"]'),null);
      assert.equal(view.document.querySelectorAll('#indicators tbody tr').length,1,metric);
      if (metric === 'bps') assert.match(period.textContent,/아직 연말 관측이 없습니다/);
      if (metric === 'per') assert.match(period.textContent,/39배 → 33.5배 · -14.1%/);
      if (metric === 'div') assert.match(period.textContent,/0% → 0% · 0%p/);
      if (metric === 'dps') assert.match(period.textContent,/0원 → 0원 · 0원/);
    } finally { view.close(); }
  }
});

test('an older price remains reachable and a custom date range is never labeled as full', () => {
  const long = render('per',{prices:[{date:'1997-04-14',close:'100'}, ...recent]});
  const custom = render('per',{search:{start:'2026-10-07'}});
  try {
    assert.equal(long.document.querySelectorAll('#period-comparison [aria-label="분석 기간"] button').length,6);
    assert.doesNotMatch(custom.document.getElementById('period-comparison').textContent,/전체 기록/);
  } finally { long.close(); custom.close(); }
});
