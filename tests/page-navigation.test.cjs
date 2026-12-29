const assert = require('node:assert/strict');
const test = require('node:test');
const React = require('react');
const { createRoot } = require('react-dom/client');
const { JSDOM } = require('jsdom');
const { loader } = require('./helpers/detail-presentation-loader.cjs');

const sections = [
  { id: 'constituents', label: '구성 종목' },
  { id: 'dividends', label: '배당 비교' },
  { id: 'profile', label: '기업 개요' },
];

async function withOutline(url, verify) {
  const dom = new JSDOM(
    '<!doctype html><html style="scroll-padding-top:84px"><body>'
    + '<header data-site-header></header><div data-detail-header></div><div data-detail-inline-outline id="root"></div>'
    + sections.map(({ id }) => '<section id="' + id + '" style="scroll-margin-top:104px"></section>').join('')
    + '</body></html>',
    { url },
  );
  const win = dom.window;
  const doc = win.document;
  let scrollY = 0;
  const positions = new Map([['constituents', 220], ['dividends', 650], ['profile', 1050]]);
  for (const { id } of sections) {
    doc.getElementById(id).getBoundingClientRect = () => ({ top: positions.get(id) });
  }
  doc.querySelector('[data-site-header]').getBoundingClientRect = () => ({ height: 60 });
  doc.querySelector('[data-detail-header]').getBoundingClientRect = () => ({ height: 40 });
  doc.querySelector('[data-detail-inline-outline]').getBoundingClientRect = () => ({ height: 48 });
  Object.defineProperty(doc.documentElement, 'scrollHeight', { value: 1400 });
  Object.defineProperty(win, 'innerHeight', { value: 900 });
  Object.defineProperty(win, 'scrollY', { get: () => scrollY });
  let runFrame;
  const globals = {
    window: win, document: doc, Element: win.Element, IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: callback => { runFrame = callback; return 1; },
    cancelAnimationFrame: () => { runFrame = undefined; },
  };
  const prior = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
  }
  const { PageNavigation } = loader()('components/page-navigation.tsx');
  const root = createRoot(doc.getElementById('root'));
  const render = (node = React.createElement(PageNavigation, { sections })) => React.act(async () => { root.render(node); });
  const move = ({ top, positions: next, event = 'scroll', hash }) => React.act(async () => {
    scrollY = top;
    for (const [id, value] of Object.entries(next)) positions.set(id, value);
    if (hash !== undefined) win.history.replaceState({}, '', url.split('#')[0] + hash);
    win.dispatchEvent(new win.Event(event));
    const nextFrame = runFrame;
    runFrame = undefined;
    nextFrame?.(0);
  });
  const active = () => [...doc.querySelectorAll('a[aria-current="location"]')].map(link => link.getAttribute('href'));
  try {
    await verify({ render, move, active, doc });
  } finally {
    await React.act(async () => { root.unmount(); });
    for (const [key, descriptor] of prior) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    win.close();
  }
}

test('document loading feedback skips in-page jumps, including repeated jumps to the same hash', async () => {
  const path = '/security/KOSPI.005930/marketcap/';
  await withOutline('http://localhost' + path + '?period=recent#price-history', async ({ render, doc }) => {
    const { DocumentNavigationFeedback } = loader()('components/document-navigation-feedback.tsx');
    await render(React.createElement(DocumentNavigationFeedback));
    const win = doc.defaultView;
    const link = doc.body.appendChild(doc.createElement('a'));
    link.dataset.documentLink = '';
    // Allow document listeners to see the click, then skip JSDOM's navigation.
    win.addEventListener('click', event => event.preventDefault());
    const click = href => React.act(async () => {
      link.href = href;
      link.click();
    });
    const status = () => doc.querySelector('[role=status]')?.textContent;
    await click(path + '?period=recent#price-history');
    assert.equal(status(), undefined);
    await click(path + '?period=recent#nearby-ranks');
    assert.equal(status(), undefined);
    await click(path + '?period=older#price-history');
    assert.equal(status(), '종목 상세를 여는 중');
    await React.act(async () => win.dispatchEvent(new win.Event('pageshow')));
    assert.equal(status(), undefined);
    await click('/company/KOSPI.005930/#current-overview');
    assert.equal(status(), '기업 상세를 여는 중');
    await React.act(async () => win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' })));
    assert.equal(status(), undefined);
  });
});

test('static metric links restore the position actually read, including after more charts arrive', async t => {
  const url = 'http://localhost/security/KOSPI.005930/per/#profile';
  await withOutline(url, async ({ render, doc, move }) => {
    const win = doc.defaultView;
    let resize;
    const shifts = [];
    win.ResizeObserver = globalThis.ResizeObserver = class {
      constructor(callback) { this.callback = callback; }
      observe() { resize = this.callback; }
      disconnect() { resize = undefined; }
    };
    win.scrollBy = ({ top }) => shifts.push(top);
    win.history.replaceState({ existing: true }, '');
    win.addEventListener('click', event => event.preventDefault());
    for (const { id } of sections) doc.getElementById(id).className = 'investor-record';
    const load = loader({ '@/components/site-document-link': {
      ...loader()('components/site-document-link.tsx'), usesStaticDocuments: true,
    } });
    const { DetailInvestorNavigation } = load('components/detail-investor-navigation.tsx');
    const { useStaticRecordAnchor } = load('components/detail-chart-visibility.tsx');
    function History() {
      useStaticRecordAnchor(true);
      return null;
    }
    await render(React.createElement(DetailInvestorNavigation, { name: '삼성전자',
      groups: [{ items: [{ label: 'BPS', href: '/security/KOSPI.005930/bps/' }] }] }));
    await move({ top: 400, positions: { constituents: -420, dividends: 115, profile: 700 } });
    const link = doc.querySelector('nav a');
    link.dispatchEvent(new win.MouseEvent('click', { bubbles: true, ctrlKey: true }));
    assert.deepEqual(win.history.state, { existing: true });
    link.click();
    assert.deepEqual(win.history.state.detailRecordPosition, { url, id: 'dividends', top: 115 });

    t.mock.method(performance, 'getEntriesByType', () => [{ type: 'back_forward' }]);
    await render(React.createElement(History));
    assert.deepEqual(win.history.state, { existing: true });
    resize();
    await move({ top: 300, positions: { dividends: 215 } });
    resize();
    await move({ top: 400, positions: { dividends: 165 } });
    assert.deepEqual(shifts, [100, 50]);
    resize();
    win.dispatchEvent(new win.Event('touchstart'));
    await move({ top: 470, positions: { dividends: 95 } });
    assert.deepEqual(shifts, [100, 50], 'a touch interrupts a pending correction');
    assert.equal(resize, undefined);

    const cached = { existing: true, detailRecordPosition: { url, id: 'dividends', top: 95 } };
    win.history.replaceState(cached, '');
    win.dispatchEvent(new win.PageTransitionEvent('pageshow', { persisted: true }));
    resize();
    await move({ top: 470, positions: { dividends: 113 } });
    assert.deepEqual(shifts, [100, 50, 18], 'a cached page can change height as the metric dialog closes');
    assert.deepEqual(win.history.state, { existing: true });
    win.dispatchEvent(new win.Event('pointerdown'));
    win.history.replaceState(cached, '', '/security/KOSPI.005930/per/?period=other');
    win.dispatchEvent(new win.PageTransitionEvent('pageshow', { persisted: true }));
    assert.equal(resize, undefined, 'another period must not restore this reading position');
  });
});

test('the outline follows the browser fragment offset and then follows manual scrolling', async () => {
  await withOutline('http://localhost/company/samsung/', async ({ render, move, active }) => {
    await render();
    assert.deepEqual(active(), ['#constituents']);
    await move({ top: 250, positions: { constituents: -110, dividends: 188, profile: 450 }, event: 'hashchange', hash: '#dividends' });
    assert.deepEqual(active(), ['#dividends']);
    await move({ top: 247, positions: { constituents: -107, dividends: 191.14, profile: 453 } });
    assert.deepEqual(active(), ['#dividends'], 'sticky title height and fractional anchor rounding do not move the active section backwards');
    await move({ top: 100, positions: { constituents: 120, dividends: 350, profile: 680 } });
    assert.deepEqual(active(), ['#constituents'], 'the previous hash does not replace the actual reading position');
  });
});

test('the outline recognizes a restored final fragment when the browser reaches its scroll limit', async () => {
  await withOutline('http://localhost/company/samsung/#profile', async ({ render, move, active }) => {
    await move({ top: 500, positions: { constituents: -190, dividends: 150, profile: 420 } });
    await render();
    assert.deepEqual(active(), ['#profile']);
    await move({ top: 260, positions: { constituents: -90, dividends: 188, profile: 640 }, event: 'popstate', hash: '#dividends' });
    assert.deepEqual(active(), ['#dividends']);
    await move({ top: 500, positions: { constituents: -390, dividends: 60, profile: 420 } });
    assert.deepEqual(active(), ['#profile'], 'scrolling to the end also reaches the final visible section');
  });
});

test('the outline uses the reached fragment margin even when the first section uses a smaller one', async () => {
  await withOutline('http://localhost/security/samsung/div/', async ({ render, move, active, doc }) => {
    doc.getElementById('constituents').style.scrollMarginTop = '96px';
    await render();
    await move({ top: 247, positions: { constituents: -107, dividends: 188, profile: 453 } });
    assert.deepEqual(active(), ['#dividends']);
  });
});

test('scrolling reuses fragment margins until the viewport changes', async () => {
  await withOutline('http://localhost/security/samsung/per/', async ({ render, move, active, doc }) => {
    const win = doc.defaultView;
    const read = win.getComputedStyle.bind(win);
    let reads = 0;
    win.getComputedStyle = el => { reads++; return read(el); };
    await render();
    const initial = reads;
    await move({ top: 200, positions: { constituents: -110, dividends: 200 } });
    assert.deepEqual(active(), ['#constituents']);
    await move({ top: 220, positions: { constituents: -130, dividends: 180 } });
    assert.deepEqual(active(), ['#dividends']);
    assert.equal(reads, initial);
    doc.getElementById('dividends').style.scrollMarginTop = '70px';
    await move({ top: 220, positions: {}, event: 'resize' });
    assert.deepEqual(active(), ['#constituents']);
    assert.ok(reads > initial);
  });
});

test('the closed mobile outline skips measurements and catches up when reopened', async () => {
  await withOutline('http://localhost/security/samsung/per/', async ({ render, move, active, doc }) => {
    const win = doc.defaultView;
    win.matchMedia = () => Object.assign(new win.EventTarget(), { matches: true });
    const { DetailInlineOutline } = loader()('components/detail-investor-navigation.tsx');
    const target = doc.getElementById('dividends');
    const bounds = target.getBoundingClientRect;
    let reads = 0;
    target.getBoundingClientRect = () => { reads++; return bounds(); };
    await render(React.createElement(DetailInlineOutline, { sections }));
    const picker = doc.querySelector('details');
    const toggle = open => React.act(async () => {
      picker.open = open;
      picker.dispatchEvent(new win.Event('toggle'));
    });
    await move({ top: 250, positions: { constituents: -110, dividends: 188, profile: 450 } });
    assert.equal(reads, 0);
    await toggle(true);
    assert.deepEqual(active(), ['#dividends']);
    assert.ok(reads > 0);
    await toggle(false);
    reads = 0;
    await move({ top: 500, positions: { constituents: -390, dividends: 60, profile: 420 } });
    assert.equal(reads, 0);
    await toggle(true);
    assert.deepEqual(active(), ['#profile']);
  });
});

test('short desktop rails reveal only the active icon and preserve keyboard focus while reading', async () => {
  await withOutline('http://localhost/company/samsung/', async ({ render, move, doc }) => {
    const win = doc.defaultView;
    win.matchMedia = () => Object.assign(new win.EventTarget(), { matches: true });
    const { DetailInvestorNavigation } = loader()('components/detail-investor-navigation.tsx');
    const groups = [{ items: [{ selected: true, href: '/company/samsung/', label: '기업 개요' }] }];
    await render(React.createElement(DetailInvestorNavigation, { name: '삼성전자', groups, sections }));
    const rail = doc.querySelector('#detail-metric-navigation');
    Object.defineProperties(rail, { scrollHeight: { value: 700 }, clientHeight: { value: 480 } });
    rail.getBoundingClientRect = () => ({ top: 60, bottom: 540 });
    const last = rail.querySelector('a[href="#profile"]');
    last.getBoundingClientRect = () => ({ top: 588, bottom: 632 });
    const enterLast = () => move({ top: 500, positions: { constituents: -190, dividends: 150, profile: 420 } });
    await enterLast();
    assert.ok(rail.scrollTop >= 92);
    assert.equal(rail.querySelectorAll('[data-detail-side-outline] a svg').length, 1);
    assert.ok(last.querySelector('svg[aria-hidden="true"]'));
    assert.equal(last.getAttribute('aria-current'), 'location');
    const first = rail.querySelector('a[aria-current="page"]');
    await move({ top: 0, positions: { constituents: 220, dividends: 650, profile: 1050 } });
    assert.equal(rail.scrollTop, 0);
    assert.equal(last.querySelector('svg'), null);
    first.focus();
    await enterLast();
    assert.equal(doc.activeElement, first);
    assert.equal(rail.scrollTop, 0);
  });
});
