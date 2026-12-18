const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader, renderToStaticMarkup } = require('./helpers/detail-presentation-loader.cjs');

const load = loader();
const { distributionProfile } = load('components/chart-metric-distribution.tsx');
const { tooltipPosition } = load('components/chart-metric-heatmap.tsx');

test('histogram retains ties and includes both ends, density samples cover the full numeric axis', () => {
  const sample = [...Array(300).fill(0), ...Array(350).fill(1), .3, .9];
  const { bins, curve, top } = distributionProfile(sample);
  assert.equal(bins[0].count,300);
  assert.equal(bins[3].count,1);
  assert.equal(bins.at(-1).count,351);
  assert.equal(bins.reduce((sum, b) => sum + b.count, 0), sample.length);
  assert.equal(curve.length,129);
  assert.ok(curve[0] > curve[64] && curve[128] > curve[0]);
  assert.ok(curve.every(n => n >= 0 && n <= top));
  const flat = distributionProfile([.5,.5,.5]);
  assert.equal(flat.bins.length,1);
  assert.equal(flat.bins[0].count,3);
  assert.deepEqual(flat.curve,[]);
});

test('a selected range uses its own distribution without replacing the published value by the last sample', () => {
  let props;
  const {DetailFinancialAnalysis} = loader({
    'next/dynamic': () => data => { props = data; return null; },
    '@/components/detail-chart-visibility': { ChartWhenVisible: ({children}) => children },
  })('components/restored-detail-charts.tsx');
  const rows = [{date:'2025-01-10',value:'1'},{date:'2025-01-13',value:'5'}];
  function render(metric,currentValue) {
    return renderToStaticMarkup(React.createElement(DetailFinancialAnalysis,{metric,currentValue,rows,name:'종목',kind:'distribution'}));
  }
  for (const metric of ['bps','per','dps']) {
    render(metric,'2');
    assert.deepEqual(props.markers.map(m=>[m.label,m.plot]),[['평균',.5],['중앙값',.5],['현재',.25]]);
    render(metric,'6');
    assert.equal(props.markers[2].outside,'최고 초과');
    render(metric,null);
    assert.equal(props.markers[2].plot,null);
  }
  render('dps','0');
  assert.equal(props.markers[2].outside,'최저 미만');
  render('per','0');
  assert.equal(props.markers[2].plot,null);
});

test('heatmap tooltip fits either edge of narrow screens and switches around the sticky header', () => {
  for (const viewport of [320,390,1135]) {
    const right = tooltipPosition({left:viewport - 42,width:66,top:320,bottom:348},viewport);
    const left = tooltipPosition({left:-24,width:66,top:133,bottom:161},viewport);
    assert.equal(right.left + right.width,viewport - 16);
    assert.equal(right.above,true);
    assert.equal(left.left,16);
    assert.equal(left.above,false);
    assert.ok(left.top > 161);
  }
});
