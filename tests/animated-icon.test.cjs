const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { JSDOM } = require('jsdom');
const { createBusinessPageLoader } = require('./helpers/business-page-loader.cjs');

test('animated icons keep their child and cancel obsolete runs on input changes', async t => {
  const dom = new JSDOM('<!doctype html><div id="host"></div>');
  t.after(() => dom.window.close());
  const globals = { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element, SVGElement: dom.window.SVGElement, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }

  // Keep the real child slot and React event handlers. Complete motion runs explicitly.
  const calls = [];
  const finishes = [];
  const controls = {
    set: label => calls.push('set ' + label),
    start: label => {
      calls.push(label);
      return label === 'animate' ? new Promise(resolve => finishes.push(resolve)) : Promise.resolve();
    },
  };
  let visible = false;
  const { AnimateIcon } = createBusinessPageLoader({
    'motion/react': { ...require('motion/react'), useAnimation: () => controls },
    '@/hooks/use-is-in-view': { useIsInView: ref => ({ ref, isInView: visible }) },
  }).load('components/animate-ui/icons/icon.tsx');
  const root = require('react-dom/client').createRoot(document.getElementById('host'));
  const ref = React.createRef();
  let enters = 0;
  const render = props => React.act(async () => root.render(React.createElement(AnimateIcon,
    { asChild: true, ...props },
    React.createElement('button', { ref, onMouseEnter: () => enters++ }, '복사'))));
  const fire = type => React.act(async () => {
    ref.current.dispatchEvent(new window.MouseEvent(type, { bubbles: true }));
  });
  try {
    await render({ animateOnHover: true, completeOnStop: true });
    const button = ref.current;
    assert.ok(button instanceof HTMLElement);
    calls.length = 0;
    await fire('mouseover');
    await fire('mouseout');
    assert.deepEqual(calls, ['animate'], 'completeOnStop lets the current run finish');
    await fire('mouseover');
    await React.act(async () => finishes.shift()());
    assert.deepEqual(calls, ['animate', 'animate'], 'an old completion cannot reset a new hover');
    assert.equal(enters, 2);
    assert.equal(ref.current, button);
    await fire('mouseout');
    await React.act(async () => finishes.shift()());
    assert.equal(calls.at(-1), 'initial');

    await render({ animateOnTap: true });
    calls.length = 0;
    await fire('pointerdown');
    await fire('pointerup');
    await React.act(async () => finishes.shift()());
    assert.deepEqual(calls, ['animate', 'initial']);
    await render({ animateOnView: true });
    calls.length = 0;
    visible = true;
    await render({ animateOnView: true });
    assert.deepEqual(calls, ['animate']);
    assert.equal(ref.current, button);
  } finally {
    await React.act(async () => root.unmount());
  }
  assert.equal(ref.current, null);
  await React.act(async () => finishes.shift()());
  assert.deepEqual(calls, ['animate'], 'unmount leaves no pending reset');
});
