const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const React = require('react');
const { loader, renderToStaticMarkup } = require('./helpers/detail-presentation-loader.cjs');

const reading = { day: '2023-12-28', selectDay() {} };
const load = loader({ '@/components/detail-reading': { useReading: () => reading } });
const { DetailAnnualTable } = load('components/detail-annual-table.tsx');
const { detailAnnualRows } = load('lib/detail-presentation.ts');
const rows = detailAnnualRows([
  { date: '2019-12-30', value: '100' }, { date: '2020-12-30', value: '110' },
  { date: '2021-12-30', value: '120' }, { date: '2022-12-29', value: '140' },
  { date: '2023-12-28', value: '40' }, { date: '2024-12-30', value: '44' },
  { date: '2025-12-30', value: '50' }, { date: '2026-10-16', value: '2000' },
]);
function render(props) {
  const markup = renderToStaticMarkup(React.createElement(DetailAnnualTable, {
    rows, label: 'EPS', formatValue: String, formatDetailValue: String, ...props,
  }));
  return JSDOM.fragment(markup);
}
test('the selected interval shows all years and marks completed-year extremes and the largest absolute move', () => {
  for (const props of [{ financialMetric: 'eps' }, { financialMetric: 'div' }, { layout: 'closing-price' }, { layout: 'marketcap' }]) {
    const table = render(props);
    const records = [...table.querySelectorAll('tbody tr')];
    assert.equal(records.length, 8);
    assert.equal(table.querySelectorAll('tbody').length, 1);
    assert.equal(table.querySelector('.annualRecordsToggle'), null);
    assert.match(records[0].textContent, /연중/);
    assert.doesNotMatch(records[0].textContent, /최고|최저|최대 변동/);
    assert.match(records[4].textContent, /최고/);
    assert.match(records[3].textContent, /최저.*최대 변동/);
    assert.equal(records[3].getAttribute('aria-current'), 'date');
    assert.equal(records[3].querySelector('button[aria-pressed="true"] time').dateTime, reading.day);
    const narrow = render({ ...props, rows: rows.slice(0, 3) });
    assert.match(narrow.querySelectorAll('tbody tr')[1].textContent, /최고.*최대 변동/);
    assert.match(narrow.querySelectorAll('tbody tr')[2].textContent, /최저/);
  }
});

test('partial coverage and incomplete years are displayed but cannot claim a year-end record', () => {
  const sample = detailAnnualRows([
    { date: '2019-12-30', value: '9007199254740992' },
    { date: '2020-12-30', value: '9007199254740993' },
    { date: '2021-11-30', value: '1' },
    { date: '2022-12-29', value: '2', observedCount: 1, targetCount: 2 },
    { date: '2023-12-28', value: null },
    { date: '2024-12-30', value: '4', partial: true },
  ]);
  const table = render({ layout: 'marketcap', label: '등록 종목 합계', rows: sample, formatValue: () => '요약 금액' });
  const records = [...table.querySelectorAll('tbody tr')];
  assert.match(records[5].textContent, /9007199254740992.*최저/);
  assert.match(records[4].textContent, /9007199254740993.*최고/);
  assert.ok(records[4].querySelector('details').open);
  assert.equal(table.querySelectorAll('.annualHighlight').length, 2);
});
