const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { JSDOM } = require('jsdom');
const { loader } = require('./helpers/detail-presentation-loader.cjs');

const rows = [
  { date: '2022-01-03', value: '6' },
  { date: '2022-04-29', value: '8' },
  { date: '2022-12-29', value: null, state: 'source_missing' },
  { date: '2023-12-28', value: null },
  { date: '2024-12-30', value: '5' },
];

test('annual averages link to the last contributing day while year-end records preserve missing values', () => {
  const { aggregateDetailRows, detailAnnualRows } = loader()('lib/detail-presentation.ts');
  const annual = aggregateDetailRows(rows, 'year');
  assert.deepEqual(annual.map(row => [row.date, row.value, row.providedCount]), [
    ['2022-04-29', '7', 2], ['2023-12-28', null, 0], ['2024-12-30', '5', 1],
  ]);
  for (const metric of ['per', 'pbr', 'eps', 'div', 'bps']) {
    const end = detailAnnualRows(rows, metric).at(-1);
    assert.equal(end.date, '2022-12-29');
    assert.equal(end.value, null);
  }
});

test('linked chart marks distinguish annual means from actual dates and offer one action for a single point', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const container = dom.window.document.querySelector('#root');
  const saved = new Map();
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const root = require('react-dom/client').createRoot(container);
  try {
    let selected, plot;
    const load = loader({
      '@/components/marketcap-chart-range': { useObservationDate: () => '', selectObservation: day => { selected = day; } },
      '@/components/detail-chart-visibility': { ChartWhenVisible: ({ children }) => children },
      'next/dynamic': () => props => { plot = props; return null; },
    });
    const { ReadingProvider } = load('components/detail-reading.tsx');
    const { DetailHistoryChart } = load('components/detail-history-chart.tsx');
    const { DETAIL_METRICS } = load('lib/detail-presentation.ts');
    function render(metric) {
      const { label, unit } = DETAIL_METRICS[metric];
      React.act(() => root.render(React.createElement(ReadingProvider,
        { metric, rows, end: rows.at(-1).date, period: 'all', companion: [], prices: [], events: [] },
        React.createElement(DetailHistoryChart, { metric, label, unit, rows, annual: metric === 'bps' }))));
    }
    for (const metric of ['per', 'pbr', 'eps', 'div']) {
      render(metric);
      React.act(() => [...container.querySelectorAll('.choices button')].find(button => button.textContent === '연간').click());
      assert.equal(plot.label, DETAIL_METRICS[metric].label + ' 평균');
      assert.equal(plot.data[1].plot, null);
      const high = container.querySelectorAll('.marks button')[1];
      assert.equal(high.querySelector('span').textContent, '최고 · 2022년 평균');
      assert.equal(high.querySelector('time').dateTime, '2022-04-29');
      selected = undefined;
      React.act(() => high.click());
      assert.equal(selected, '2022-04-29');
    }
    render('bps');
    assert.equal(plot.label, 'BPS');
    assert.equal(plot.singlePoint, true);
    assert.equal(container.querySelectorAll('.marks button').length, 1);
    assert.equal(container.querySelector('.marks span').textContent, '관측값');
    assert.equal(container.querySelector('.marks time').dateTime, '2024-12-30');
  } finally {
    React.act(() => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
