const assert = require('node:assert/strict');
const test = require('node:test');
const React = require('react');
const { renderToString } = require('react-dom/server');
const { JSDOM } = require('jsdom');
const { createBusinessPageLoader } = require('./helpers/business-page-loader.cjs');

test('the company table picks one layout for all rows and reevaluates it when available space changes', async t => {
  const dom = new JSDOM('<div id="root"></div>');
  const { window } = dom;
  const fonts = new window.EventTarget();
  Object.defineProperty(window.document, 'fonts', { value: fonts });
  let width = 180, fontWidth = 0, nextFrame = 0, root;
  const frames = new Map();
  const observers = [];

  class ResizeObserver {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.target = null; }
    emit() { this.callback([{ contentRect: { width } }]); }
  }

  const globals = {
    window, document: window.document, ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: callback => { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame: id => frames.delete(id),
  };
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  t.after(async () => {
    if (root) await React.act(async () => root.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    window.close();
  });

  t.mock.method(window.HTMLElement.prototype, 'getBoundingClientRect', function () {
    if (this.classList.contains('identity')) return new window.DOMRect(0, 0, width - 48, 22);
    if (this.classList.contains('code')) return new window.DOMRect(0, 0, Number(this.dataset.inlineWidth) + fontWidth, 16);
    return new window.DOMRect(0, 0, width, 100);
  });

  const { RankingIdentityLayout } = createBusinessPageLoader().load('components/ranking-identity-layout.tsx');
  const { hydrateRoot } = require('react-dom/client');
  const tableView = entries => React.createElement(RankingIdentityLayout, { className: 'responsiveTable' },
    React.createElement('table', { 'data-identity-layout': 'stacked' },
      React.createElement('tbody', null, entries.map(([name, ticker, inlineWidth]) => React.createElement('tr', { key: ticker },
        React.createElement('td', null, React.createElement('span', { className: 'identity' },
          React.createElement('span', { className: 'name' }, name),
          React.createElement('span', { className: 'code', 'data-inline-width': inlineWidth }, `${ticker} · KOSPI`))))))));
  const firstPage = tableView([['삼성전기', '009150', 110], ['LG에너지솔루션', '373220', 170]]);
  const mount = window.document.getElementById('root');
  const table = () => mount.querySelector('table');
  const flush = () => {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(callback => callback(0));
  };

  mount.innerHTML = renderToString(firstPage);
  assert.equal(table().dataset.identityLayout, 'stacked');
  const hydrationErrors = [];
  await React.act(async () => {
    root = hydrateRoot(mount, firstPage, { onRecoverableError: error => hydrationErrors.push(error) });
  });
  assert.equal(table().dataset.identityLayout, 'stacked');
  assert.deepEqual(hydrationErrors, []);
  assert.deepEqual(observers.map(observer => observer.target), [mount.firstElementChild]);
  observers[0].emit();
  assert.equal(frames.size, 0);

  width = 240;
  observers[0].emit();
  observers[0].emit();
  assert.equal(frames.size, 1);
  flush();
  assert.equal(table().dataset.identityLayout, 'inline');

  fontWidth = 30;
  fonts.dispatchEvent(new window.Event('loadingdone'));
  flush();
  assert.equal(table().dataset.identityLayout, 'stacked');

  await React.act(async () => root.render(tableView([['기아', '000270', 100]])));
  assert.equal(table().dataset.identityLayout, 'inline');
  assert.equal(table().textContent, '기아000270 · KOSPI');
  assert.equal(observers[0].target, null);

  fonts.dispatchEvent(new window.Event('loadingdone'));
  assert.equal(frames.size, 1);
  await React.act(async () => root.unmount());
  root = null;
  assert.equal(frames.size, 0);
  assert.equal(observers[1].target, null);
});
