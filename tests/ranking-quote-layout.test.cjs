const assert = require('node:assert/strict');
const test = require('node:test');
const { createBusinessPageLoader } = require('./helpers/business-page-loader.cjs');
const { layoutRankingQuote } = createBusinessPageLoader().load('lib/ranking-quote-layout.ts');

const quote = values => layoutRankingQuote(values.map((close, i) => ({ date: '2026-10-0' + (i + 1), close })));

test('the viewBox preserves the date spacing and six decimal places of the display ratio', () => {
  const prices = [
    { date: '2026-10-01', close: '9007199254740992' },
    { date: '2026-10-02', close: '9007199254740993' },
    { date: '2026-10-05', close: '9007199255740992' },
    { date: '2026-10-07', close: '9007199254740994' },
  ];
  const snapshot = JSON.stringify(prices);
  const layout = layoutRankingQuote(prices);
  assert.equal(layout.viewBox, '0 0 10000 10000');
  assert.deepEqual(layout.segments, ['0.00,10000.00 1666.67,9999.99 6666.67,0.00 10000.00,9999.98']);
  assert.equal(layout.endpoint.left, 100);
  assert.ok(Math.abs(layout.endpoint.top - 99.9998) < 1e-10);
  assert.deepEqual(layout.isolated, []);
  assert.equal(JSON.stringify(prices), snapshot);
});

test('the last observation alone decides whether to show an endpoint, even across gaps', () => {
  const layout = quote(['10', null, '5', '15', null, '10']);
  assert.equal(layout.segments.length, 3);
  assert.deepEqual(layout.isolated, [{ left: 0, top: 50 }, { left: 100, top: 50 }]);
  assert.deepEqual(layout.endpoint, { left: 100, top: 50 });
  assert.deepEqual(quote(['0']).endpoint, { left: 50, top: 50 });
  assert.deepEqual(quote(['1', '1']).endpoint, { left: 100, top: 50 });
  for (const prices of [['0', null], ['1', 'bad'], [null], []]) {
    assert.equal(quote(prices).endpoint, null);
  }
});
