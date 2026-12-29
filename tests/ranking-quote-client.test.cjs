const assert = require('node:assert/strict');
const test = require('node:test');
const React = require('react');
const { renderToString } = require('react-dom/server');
const { JSDOM } = require('jsdom');
const { createBusinessPageLoader } = require('./helpers/business-page-loader.cjs');

async function withQuote(run) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
  const hydrationErrors = [];
  const unexpected = name => () => { throw new Error('Unexpected quote work: ' + name); };
  const values = {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    ResizeObserver: class { constructor() { throw new Error('No per-row plot observers'); } },
    IntersectionObserver: undefined, requestAnimationFrame: unexpected('frame'),
    getComputedStyle: unexpected('style measurement'), fetch: unexpected('network'),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map(Object.keys(values).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  let root;
  try {
    const loader = createBusinessPageLoader();
    const { RankingQuote } = loader.load('components/ranking-quote.tsx');
    const { createRankingRows } = loader.load('lib/ranking-view.ts');
    const { prepareRankingTableRow } = loader.load('lib/ranking-quote-layout.ts');
    const { hydrateRoot } = require('react-dom/client');
    const container = document.getElementById('root');
    const element = (prices, prepared = false) => {
      const [row] = createRankingRows([{ securityId: 'security-1', korName: '예시종목', ticker: '005930', exchange: 'KOSPI',
        currentRank: 1, value: '1000', prices: prices.map((close, index) => ({ date: `2026-10-0${index + 1}`, close, rate: '2' })) }], 'marketcap', 'security');
      const input = prepared ? JSON.parse(JSON.stringify(prepareRankingTableRow(row))) : row;
      if (prepared) assert.equal(Object.hasOwn(input, 'prices'), false);
      return React.createElement(React.StrictMode, null, React.createElement(RankingQuote, { row: input }));
    };
    const initial = element(['100', '200'], true);
    container.innerHTML = renderToString(initial);
    for (const prices of [['100', '200'], ['0', null, '9007199254740993'], ['1', null], []]) {
      assert.equal(renderToString(element(prices, true)), renderToString(element(prices)));
    }
    const html = container.innerHTML;
    await React.act(async () => {
      root = hydrateRoot(container, initial, { onRecoverableError: error => hydrationErrors.push(error) });
    });
    await run({ html, container, render: prices => React.act(async () => root.render(element(prices))) });
    assert.deepEqual(hydrationErrors, []);
  } finally {
    if (root) await React.act(async () => root.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    dom.window.close();
  }
}

test('SSR lines, labels and endpoint hydrate and resize without a per-row measurement pass', () => withQuote(async ({ html, container }) => {
  assert.match(html, /200원/);
  assert.match(html, /\+2\.00%/);
  const svg = container.querySelector('.quoteSeries svg');
  assert.equal(svg.getAttribute('preserveAspectRatio'), 'none');
  assert.equal(svg.querySelector('polyline').getAttribute('vector-effect'), 'non-scaling-stroke');
  const marker = container.querySelector('.sparklineEndpoint');
  assert.equal(marker.parentElement, svg.parentElement);
  assert.equal(marker.style.left, '100%');
  assert.equal(marker.style.top, '0%');
  for (const width of [110, 450, 90]) {
    container.style.width = width + 'px';
    await React.act(async () => window.dispatchEvent(new window.Event('resize')));
    assert.equal(container.innerHTML, html);
  }
}));

test('row changes keep isolated observations round and never retarget missing prices', () => withQuote(async ({ container, render }) => {
  await render(['100', null, '200']);
  const dots = [...container.querySelectorAll('circle')];
  assert.equal(dots.length, 2);
  assert.deepEqual(dots.map(dot => [dot.getAttribute('cx'), dot.getAttribute('cy'), dot.getAttribute('r')]),
    [['0%', '100%', '2'], ['100%', '0%', '2']]);
  assert.ok(dots.every(dot => !dot.ownerSVGElement.hasAttribute('viewBox')));
  assert.equal(dots[0].ownerSVGElement.parentElement, container.querySelector('.sparklineEndpoint').parentElement);
  await render(['100', null]);
  assert.match(container.textContent, /가격 정보 없음/);
  assert.equal(container.querySelector('.sparklineEndpoint'), null);
  assert.equal(container.querySelectorAll('circle').length, 1);
  await render([null]);
  assert.equal(container.querySelector('svg'), null);
  assert.equal(container.querySelector('[role=img]').getAttribute('aria-label'), '가격 추이 정보 없음');
}));
