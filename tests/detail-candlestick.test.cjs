const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { loader } = require('./helpers/detail-presentation-loader.cjs');

const { prepareCandleHistory, groupCandleHistory, priceMarks, analysisBounds } = loader()('components/chart-candlestick-data.ts');

test('calendar bars preserve a selected trade, real extrema dates, Monday boundaries and exact summed volume', () => {
  const daily = prepareCandleHistory([
    { date: '2024-12-30', open: 106, high: 120, low: 98, close: 105, volume: 200 },
    { date: '2025-01-02', open: 103, high: 132, low: 78, close: 115, volume: '9007199254740993' },
    { date: '2025-01-03', open: 108, high: 128, low: 95, close: 121, volume: 1 },
    { date: '2025-01-06', open: 112, high: 119, low: 72, close: 104, volume: 2 },
    { date: '2025-02-03', open: 101, high: 116, low: 88, close: 107, volume: 4 },
    { date: '2025-02-04', close: null, volume: 0 },
  ]);
  assert.equal(groupCandleHistory(daily, 'day'), daily);
  const weekly = groupCandleHistory(daily, 'week');
  assert.equal(weekly.days.length, 3);
  assert.equal(weekly.index.get('2025-01-02'), 0);
  assert.equal(weekly.index.get('2025-01-06'), 1);
  assert.equal(weekly.days[0].volume, '9007199254741194');
  const monthly = groupCandleHistory(daily, 'month');
  assert.equal(monthly.days.length, 3);
  assert.equal(monthly.index.get('2025-01-02'), 1);
  const yearly = groupCandleHistory(daily, 'year');
  assert.equal(yearly.days.length, 2);
  const { open, high, low, close, volume } = yearly.days[yearly.index.get('2025-01-02')];
  assert.deepEqual([open, high, low, close, volume], [103, 132, 72, 107, '9007199254741000']);
  const dates = priceMarks(yearly.days, { from: 0, to: 1 }).marks.map(m => m.date);
  assert.deepEqual(dates, ['2025-01-06', '2025-01-02', '2025-02-03']);
});

test('a missing traded high or volume cannot become a manufactured weekly extreme or total', () => {
  const rows = [
    { date: '2025-01-06', open: 112, high: 119, low: 72, close: 104, volume: 2 },
    { date: '2025-01-07', close: 144, volume: null },
  ];
  const { days } = groupCandleHistory(prepareCandleHistory(rows), 'week');
  assert.equal(days[0].high, null);
  assert.equal(days[0].close, 144);
  assert.equal(days[0].volume, null);
});

test('a missing or partial adjusted candle does not erase other dates or use the official close', () => {
  const data = prepareCandleHistory([
    { date: '2018-05-04', open: 53000, high: 53900, low: 52700, close: 53000, volume: '9007199254740993' },
    { date: '2018-05-02', close: null, volume: '0', officialClose: 2650000 },
    { date: '2018-05-03', close: '53000', high: 45000, low: 44000, open: 44500 },
    { date: '2018-02-30', close: 1 },
  ]);
  assert.deepEqual(data.days.map(day => [day.time, day.complete, day.high, day.close, day.volume]), [
    ['2018-05-02', false, null, null, '0'],
    ['2018-05-03', false, null, '53000', null],
    ['2018-05-04', true, 53900, 53000, '9007199254740993'],
  ]);
  assert.equal(analysisBounds(data.days, '2018-05-05'), null);
  const sample = priceMarks(data.days, analysisBounds(data.days));
  assert.equal(sample.count, 2);
  assert.equal(sample.partial, 1);
  assert.deepEqual(sample.marks.map(mark => mark.value), [52700, 53900, 53000]);
  const partial = priceMarks(data.days, analysisBounds(data.days, undefined, '2018-05-03'));
  assert.deepEqual(partial.marks.map(mark => mark.label), ['최저 종가', '최고 종가', '구간 끝']);
});

test('moving averages use the prior days including warm-up, break on a missing close and preserve decimal inputs', () => {
  const data = prepareCandleHistory(Array.from({ length: 16 }, (_, i) => ({
    date: '2026-04-' + String(i + 1).padStart(2, '0'), close: i === 10 ? null : String(i + .25), warmupOnly: i < 4,
  })));
  assert.equal(data.index.get('2026-04-05'), 0);
  assert.equal(data.days[0].average5, '2.25');
  assert.equal(data.days[5].average10, '4.75');
  assert.equal(data.days[10].average5, null);
  assert.equal(data.days[11].average5, '13.25');
  assert.equal(data.days[11].average10, null);
});

async function chartFixture(t, { legacyPane = false } = {}) {
  // Exercise the installed time scale and actual pane API. Only browser layout and paint are stubbed.
  const { window } = new JSDOM('<div id="chart"></div>', { url: 'http://localhost', pretendToBeVisual: true });
  const frames = new Map();
  let id = 0;
  window.requestAnimationFrame = cb => { frames.set(++id, cb); return id; };
  window.cancelAnimationFrame = key => frames.delete(key);
  window.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  window.HTMLCanvasElement.prototype.getContext = function () {
    return new Proxy({ canvas: this, measureText: text => ({ width: text.length * 6 }) },
      { get: (target, key) => key in target ? target[key] : () => {} });
  };
  const container = window.document.getElementById('chart');
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 360, height: 320, left: 0, top: 0, right: 360, bottom: 320 });
  const retained = new Map();
  window.IS_REACT_ACT_ENVIRONMENT = true;
  for (const key of ['window', 'document', 'location', 'devicePixelRatio', 'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT']) {
    retained.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
  }
  t.after(() => {
    window.close();
    for (const [key, descriptor] of retained) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  function flush() {
    for (let i = 0; i < 12 && frames.size; i++) {
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach(callback => callback(Date.now()));
    }
  }
  const charts = await import('lightweight-charts');
  const chartApi = legacyPane ? { ...charts, createChart(...args) {
    const chart = charts.createChart(...args);
    const addPane = chart.addPane.bind(chart);
    chart.addPane = (...params) => Object.assign(addPane(...params), { setVisible: undefined });
    return chart;
  } } : charts;
  const load = loader({ 'lightweight-charts': chartApi, '@/components/chart-theme': {
    readChartColors: () => new Proxy({}, { get: () => '#556677' }),
  } });
  return { window, container, flush, load };
}

test('an older pane API still shows the price range with or without volume', async t => {
  const { container, flush, load } = await chartFixture(t, { legacyPane: true });
  const { createCandlePlot } = load('components/chart-candlestick-plot.ts');
  let visible;
  const plot = createCandlePlot(container, true, { onRange(range) { visible = range; }, onInspect() {}, onChoose() {} });
  try {
    for (const volume of [null, 0, 12]) {
      const data = prepareCandleHistory(chartRows(8).map(row => ({ ...row, volume })));
      plot.load(data, analysisBounds(data.days), data.days[0].time);
      flush();
      assert.deepEqual(visible, { from: 0, to: 7 });
    }
  } finally {
    plot.dispose();
  }
});

test('Lightweight Charts fits 8,000 trading dates on a mobile axis and keeps user zoom when the selection changes', async t => {
  const { window, container, flush, load } = await chartFixture(t);
  const { createCandlePlot } = load('components/chart-candlestick-plot.ts');
  const data = prepareCandleHistory(Array.from({ length: 8000 }, (_, i) => ({
    date: new Date(Date.UTC(1990, 0, 1 + i)).toISOString().slice(0, 10),
    open: 100 + i, low: 93 + i, high: 110 + i, close: i % 400 === 1 ? null : 105 + i,
    volume: i % 20 === 0 ? null : 1100 + i,
  })));
  let visible;
  const plot = createCandlePlot(container, true, { onRange: range => { visible = range; }, onInspect() {}, onChoose() {} });
  try {
    const request = { from: 6760, to: 7999 };
    const select = index => { plot.load(data, request, data.days[index].time); flush(); };
    select(7999);
    assert.deepEqual(visible, request);
    plot.annotate(priceMarks(data.days, request).marks);
    plot.showAll();
    flush();
    assert.deepEqual(visible, { from: 0, to: 7999 });
    const mouse = (target, name, x, shiftKey = true) => target.dispatchEvent(new window.MouseEvent(name,
      { clientX: x, clientY: 88, shiftKey, bubbles: true, cancelable: true }));
    assert.equal(mouse(container, 'mousedown', 32, false), true, 'ordinary panning is not intercepted');
    assert.equal(mouse(container, 'mousedown', 32), false);
    mouse(window, 'mousemove', 145);
    flush();
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
    mouse(window, 'mouseup', 145);
    flush();
    assert.deepEqual(visible, { from: 0, to: 7999 });
    mouse(container, 'mousedown', 145);
    mouse(window, 'mousemove', 32);
    mouse(window, 'mouseup', 32);
    flush();
    assert.ok(visible.from > 0 && visible.to < 7999 && visible.to - visible.from < 4000);
    plot.showAll();
    flush();
    const year = groupCandleHistory(data, 'year');
    plot.load(year, analysisBounds(year.days), data.days[1000].time, data.days[1000].close);
    flush();
    assert.deepEqual(visible, { from: 0, to: year.days.length - 1 });
    plot.load(data, { from: 0, to: 7999 }, data.days[1000].time);
    flush();
    assert.deepEqual(visible, { from: 0, to: 7999 });
    select(7999);
    plot.show({ from: 1200, to: 1300 });
    flush();
    select(1240);
    assert.deepEqual(visible, { from: 1200, to: 1300 });
    select(1380);
    assert.deepEqual(visible, { from: 1330, to: 1430 });
    plot.load(data, { from: 0, to: 7999 }, data.days[1381].time);
    flush();
    assert.deepEqual(visible, { from: 1330, to: 1430 }, 'a date that expands the metric period must retain the price view');
    const sparse = prepareCandleHistory([{ date: '2000-01-03', close: 105 }]);
    plot.load(sparse, analysisBounds(sparse.days), sparse.days[0].time);
    plot.annotate(priceMarks(sparse.days, { from: 0, to: 0 }).marks);
    flush();
    assert.deepEqual(visible, { from: 0, to: 0 });
  } finally {
    plot.dispose();
  }
});

function chartRows(count) {
  return Array.from({ length: count }, (_, i) => ({
    date: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
    open: 100 + i, low: 90 + i, high: 110 + i, close: 105 + i, volume: 1000 + i,
  }));
}

test('real chart gestures pan and zoom without selecting a day on pinch release or double-tap', async t => {
  const { window, container, flush, load } = await chartFixture(t);
  const { createCandlePlot } = load('components/chart-candlestick-plot.ts');
  const data = prepareCandleHistory(chartRows(365));
  const full = analysisBounds(data.days);
  const picks = [];
  let visible;
  const plot = createCandlePlot(container, true, {
    onRange: range => { visible = range; }, onInspect() {}, onChoose: day => picks.push(day),
  });
  try {
    plot.load(data, full, data.days.at(-1).time);
    flush();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    // The top canvas of the price pane owns the library's gesture listeners.
    const pane = container.querySelectorAll('canvas')[1];
    const mouse = (type, clientX) => {
      pane.dispatchEvent(new window.MouseEvent(type, { clientX, clientY: 88, bubbles: true, cancelable: true }));
      flush();
    };
    pane.dispatchEvent(new window.WheelEvent('wheel',
      { clientX: 140, clientY: 88, deltaY: -100, bubbles: true, cancelable: true }));
    flush();
    const zoomed = visible;
    assert.ok(zoomed.from > 0 && zoomed.to < full.to);
    mouse('mousedown', 90);
    for (const x of [115, 125, 165, 200]) mouse('mousemove', x);
    mouse('mouseup', 200);
    assert.ok(visible.from < zoomed.from && visible.to < zoomed.to);
    for (let i = 0; i < 2; i++) { mouse('mousedown', 130); mouse('mouseup', 130); }
    t.mock.timers.tick(510);
    assert.deepEqual(visible, full);
    assert.deepEqual(picks, []);

    const finger = (identifier, x, y = 88) => ({ identifier, clientX: x, pageX: x, clientY: y, pageY: y, target: pane });
    const touch = (name, touches, changedTouches = touches) => {
      const result = pane.dispatchEvent(new window.TouchEvent(name, { bubbles: true, cancelable: true, touches, changedTouches }));
      flush();
      return result;
    };
    const a = finger(1, 120), b = finger(2, 160), c = finger(1, 60), d = finger(2, 220);
    touch('touchstart', [a]);
    touch('touchstart', [a, b], [b]);
    assert.equal(touch('touchmove', [c, d]), false, 'the pinch belongs to the chart');
    touch('touchend', [c], [d]);
    touch('touchend', [], [c]);
    t.mock.timers.tick(510);
    assert.ok(visible.from > 0 && visible.to < full.to);
    assert.deepEqual(picks, [], 'lifting the first finger after a pinch must not pick a day');
    const pinched = visible;
    touch('touchstart', [c]);
    touch('touchstart', [c, d], [d]);
    touch('touchmove', [a, b]);
    touch('touchend', [b], [a]);
    touch('touchend', [], [b]);
    t.mock.timers.tick(510);
    assert.ok(visible.from < pinched.from && visible.to > pinched.to);
    const widened = visible;
    touch('touchstart', [a]);
    for (const x of [135, 155, 185, 205]) assert.equal(touch('touchmove', [finger(1, x)]), false);
    touch('touchend', [], [finger(1, 205)]);
    t.mock.timers.tick(510);
    assert.ok(visible.from < widened.from && visible.to < widened.to);
    assert.deepEqual(picks, []);
    const tap = () => { touch('touchstart', [a]); touch('touchend', [], [a]); };
    tap(); t.mock.timers.tick(350); tap();
    t.mock.timers.tick(510);
    assert.deepEqual(visible, full);
    assert.deepEqual(picks, []);
    touch('touchstart', [a]);
    const scrolled = finger(1, 120, 132);
    assert.equal(touch('touchmove', [scrolled]), true, 'a vertical gesture may scroll the page');
    touch('touchend', [], [scrolled]);
    t.mock.timers.tick(510);
    assert.deepEqual(picks, []);
    tap();
    t.mock.timers.tick(510);
    assert.equal(picks.length, 1);
    assert.ok(data.index.has(picks[0]));
  } finally {
    plot.dispose();
  }
});

test('keyboard zoom keeps the selected endpoint visible, then bar changes preserve the exact chosen day', async t => {
  const { window, container, flush, load } = await chartFixture(t);
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { CandlestickChart } = load('components/chart-candlestick.tsx');
  const root = createRoot(container);
  const rows = chartRows(80);
  const update = callback => { React.act(callback); React.act(flush); };
  try {
    update(() => root.render(React.createElement(CandlestickChart, { history: { rows } })));
    const keyboard = key => update(() => {
      container.querySelector('[tabindex="0"]').dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
    });
    const dates = () => container.querySelector('.range strong').textContent;
    keyboard('+');
    assert.equal(dates(), rows[40].date + ' ~ ' + rows[79].date);
    assert.doesNotMatch(container.textContent, /선택일은 보이는 구간 밖/);
    keyboard('ArrowLeft');
    const selected = () => container.querySelector('.readingTitle time').dateTime;
    assert.equal(selected(), rows[78].date);
    keyboard('0');
    assert.equal(dates(), rows[0].date + ' ~ ' + rows[79].date);
    for (const unit of ['주봉', '월봉', '연봉', '일봉']) {
      update(() => [...container.querySelectorAll('.intervals button')].find(button => button.textContent === unit).click());
      assert.equal(selected(), rows[78].date, unit);
    }
    update(() => container.querySelector('.marks button').click());
    assert.equal(selected(), rows[0].date);
    keyboard('+');
    assert.equal(dates(), rows[0].date + ' ~ ' + rows[39].date);
  } finally {
    React.act(() => root.unmount());
  }
});
