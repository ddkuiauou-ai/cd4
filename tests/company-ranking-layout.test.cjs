const assert = require('node:assert/strict');
const test = require('node:test');
const React = require('react');
const { renderToString } = require('react-dom/server');
const { JSDOM } = require('jsdom');
const { createBusinessPageLoader } = require('./helpers/business-page-loader.cjs');

async function renderRankingTable(t) {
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
    window, document: window.document, Element: window.Element, ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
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

  t.mock.method(window, 'getComputedStyle', element => ({ columnGap: element.tagName === 'A' ? '8px' : '6px' }));
  t.mock.method(window.HTMLElement.prototype, 'getBoundingClientRect', function () {
    if (this.classList.contains('name')) return new window.DOMRect(24, 0, Number(this.dataset.width) + fontWidth, 22);
    if (this.classList.contains('code')) return new window.DOMRect(0, 0, 60, 16);
    if (this.classList.contains('rowArrow')) return new window.DOMRect(0, 0, 16, 16);
    return new window.DOMRect(0, 0, width, 100);
  });

  const { RankingIdentityLayout } = createBusinessPageLoader().load('components/ranking-identity-layout.tsx');
  const { hydrateRoot } = require('react-dom/client');
  const h = React.createElement;
  const tableView = entries => h(RankingIdentityLayout, { className: 'responsiveTable' },
    h('table', { 'data-identity-layout': 'stacked' },
      h('tbody', null, entries.map(([name, ticker, nameWidth]) => h('tr', { key: ticker },
        h('td', null, h('a', { href: '/security/' + ticker },
          h('span', { className: 'identity' },
            h('span', { className: 'name', 'data-width': nameWidth }, name),
            h('span', { className: 'code' }, `${ticker} · KOSPI`)),
          h('span', { className: 'rowArrow' }))))))));
  const firstPage = tableView([['삼성전기', '009150', 44], ['LG에너지솔루션', '373220', 104]]);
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
  return {
    window, table, tableView, mount, root, fonts, frames, flush, observers,
    setWidth: value => { width = value; observers[0].emit(); },
    setFontWidth: value => { fontWidth = value; },
    unmount: async () => { await React.act(async () => root.unmount()); root = null; },
  };
}

test('the company table picks one layout for all rows and reevaluates it when available space changes', async t => {
  const { window, table, tableView, mount, root, fonts, frames, flush, observers, setWidth, setFontWidth, unmount } =
    await renderRankingTable(t);
  assert.deepEqual(observers.map(observer => observer.target), [mount.firstElementChild]);
  observers[0].emit();
  assert.equal(frames.size, 0);

  const writes = new window.MutationObserver(() => {});
  writes.observe(table(), { attributes: true });
  setWidth(217);
  flush();
  assert.equal(table().dataset.identityLayout, 'stacked', 'the gap and arrow also need room');
  assert.deepEqual(writes.takeRecords(), [], 'no temporary inline layout to measure a narrow table');
  writes.disconnect();

  setWidth(218);
  observers[0].emit();
  observers[0].emit();
  assert.equal(frames.size, 1);
  flush();
  assert.equal(table().dataset.identityLayout, 'inline');

  setFontWidth(30);
  fonts.dispatchEvent(new window.Event('loadingdone'));
  flush();
  assert.equal(table().dataset.identityLayout, 'stacked');

  await React.act(async () => root.render(tableView([['기아', '000270', 34]])));
  assert.equal(table().dataset.identityLayout, 'inline');
  assert.equal(table().textContent, '기아000270 · KOSPI');
  assert.equal(observers[0].target, null);

  fonts.dispatchEvent(new window.Event('loadingdone'));
  assert.equal(frames.size, 1);
  await unmount();
  assert.equal(frames.size, 0);
  assert.equal(observers[1].target, null);
});

test('the table defers only mouse highlights during scrolling and releases pending work on unmount', async t => {
  const { window: win, table, unmount } = await renderRankingTable(t);
  const doc = win.document;
  const rows = [...table().querySelectorAll('tr')];
  let timeout;
  t.mock.method(win, 'setTimeout', callback => { timeout = callback; return 1; });
  t.mock.method(win, 'clearTimeout', () => { timeout = null; });
  const hover = (i, pointerType = 'mouse') => rows[i].querySelector('a').dispatchEvent(
    Object.assign(new win.Event('pointerover', { bubbles: true }), { pointerType }));
  const highlighted = () => [...doc.querySelectorAll('tr[data-hovered]')];
  hover(0, 'touch');
  assert.deepEqual(highlighted(), []);
  hover(0);
  assert.deepEqual(highlighted(), [rows[0]]);
  const wheel = new win.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 80 });
  rows[0].dispatchEvent(wheel);
  assert.equal(wheel.defaultPrevented, false);
  hover(1);
  assert.deepEqual(highlighted(), []);
  win.dispatchEvent(new win.Event('scroll'));
  assert.deepEqual(highlighted(), []);
  const second = rows[1].querySelector('a');
  second.focus();
  assert.equal(doc.activeElement, second);
  timeout();
  assert.deepEqual(highlighted(), [rows[1]]);
  doc.querySelector('tbody').dispatchEvent(new win.Event('pointerleave'));
  assert.deepEqual(highlighted(), []);
  hover(0);
  win.dispatchEvent(new win.Event('scroll'));
  await unmount();
  assert.equal(timeout, null);
});
