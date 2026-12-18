const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { HeatMap } = require('@nivo/heatmap');
const { loader, renderToStaticMarkup } = require('./helpers/detail-presentation-loader.cjs');

function renderCalendar(metric, rows) {
  let chart, pick;
  const picked = [];
  const load = loader({
    'next/dynamic': () => props => {
      pick = props.onPick;
      return React.createElement(load('components/chart-metric-heatmap.tsx').default, props);
    },
    '@/components/detail-reading': { useReading: () => ({ selectDay: day => picked.push(day) }) },
    '@/components/detail-chart-visibility': { ChartWhenVisible: ({ children }) => children },
    '@nivo/heatmap': { ResponsiveHeatMap: props => {
      chart = props;
      return React.createElement(HeatMap, { ...props, width: 640, height: 440 });
    } },
  });
  const { DetailFinancialAnalysis } = load('components/restored-detail-charts.tsx');
  const html = renderToStaticMarkup(React.createElement(DetailFinancialAnalysis, { metric, rows, kind: 'monthly', name: '종목' }));
  return { chart, html, pick, picked };
}

for (const metric of ['per', 'bps', 'dps']) {
  test(`${metric} keeps full missing years distinct from partial-year padding and real zero observations`, () => {
    const { chart, html, pick, picked } = renderCalendar(metric, [
      { date: '2025-03-28', value: null },
      { date: '2025-02-28', value: '123' },
      { date: '2022-12-30', value: '14', state: 'source_missing' },
      { date: '2022-12-12', value: '0' },
      { date: '2022-12-01', value: '21' },
      { date: '2022-11-01', value: null },
    ]);
    assert.match(html, /2022-11 ~ 2025-03 · 29개월 중 2개월 제공/);
    assert.match(html, /미제공 27개월/);
    assert.match(html, /빈칸은 기간 밖/);
    assert.equal(chart.data.length, 12);
    assert.equal(chart.animate, false, 'crossing from an empty cell to a value must not tween currentColor');
    assert.equal(chart.legends.length, 1);
    assert.deepEqual(chart.data[0].data.map(cell => cell.x), ['2025', '2024', '2023', '2022']);
    assert.equal(html.match(/>—<\/text>/g)?.length, 27);
    assert.match(html, />0<\/text>/);
    const label = (month, year) => {
      const data = chart.data[month - 1].data.find(cell => cell.x === year);
      return chart.label({ serieId: month + '월', data, value: data.y });
    };
    assert.equal(label(1, '2022'), '');
    assert.equal(label(11, '2022'), '—');
    assert.equal(label(12, '2022'), '0');
    assert.equal(label(3, '2024'), '—');
    assert.equal(label(3, '2025'), '—');
    assert.equal(label(4, '2025'), '');
    pick('1월', '2022');
    pick('3월', '2024');
    pick('12월', '2022');
    assert.deepEqual(picked, ['2022-12-12']);
  });
}

test('a new listing keeps a single observed month, and an empty period has no synthetic chart', () => {
  const { html, chart } = renderCalendar('dps', [{ date: '2026-05-22', value: '0' }]);
  assert.match(html, /2026-05-22 · 1개월 · 각 월의 마지막 제공값/);
  assert.equal(chart.data.length, 1);
  assert.equal(chart.data[0].id, '5월');
  assert.deepEqual(chart.legends, []);
  assert.match(html, /마지막 제공값 · 0원/);
  const empty = renderCalendar('per', [{ date: '2026-06-01', value: null }]);
  assert.equal(empty.chart, undefined);
  assert.match(empty.html, /기록이 없습니다/);
});

test('a constant series keeps its unit and gaps without repeating identical color ticks', () => {
  for (const [metric, unit] of [['per','배'], ['bps','원'], ['dps','원']]) {
    const { chart, html } = renderCalendar(metric, [
      { date:'2025-10-31', value:'99.00' }, { date:'2025-12-30', value:'99' },
    ]);
    assert.deepEqual(chart.legends, []);
    assert.ok(html.includes('99' + unit));
    assert.match(html, /미제공 1개월/);
  }
});
