'use client';

import { Bar, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis, usePlotArea } from 'recharts';
import styles from './chart-metric-analysis.module.css';

type Marker = { label: string; value: string; plot: number | null; outside: string };
type DistributionProps = {
  data: number[];
  markers: Marker[];
  unit: string;
  formatCoordinate: (value: number) => string;
  formatDetailCoordinate: (value: number) => string;
  sourceSummary: string;
};

/** Input is the projection onto [0,1]. Ties retain their observed day count. */
export function distributionProfile(data: number[]) {
  const weights = new Map<number, number>();
  for (const value of data) weights.set(value, (weights.get(value) ?? 0) + 1);
  const count = weights.size === 1 ? 1 : 10;
  const bins = Array.from({ length: count }, (_, i) =>
    ({ from: i / count, to: (i + 1) / count, count: 0 }));
  for (const [value, n] of weights) bins[Math.min(count - 1, Math.floor(value * count))].count += n;

  // Gaussian KDE in the same units as the bars (observations per bin).
  // The bandwidth cannot fall below half a bin for long runs of identical amounts.
  const mean = data.reduce((sum, v) => sum + v, 0) / data.length;
  const sd = Math.sqrt(data.reduce((sum, v) => sum + (v - mean) ** 2, 0) / Math.max(1, data.length - 1));
  const h = Math.max(.5 / count, 1.06 * sd * data.length ** -.2);
  const curve = count === 1 ? [] : Array.from({ length: 129 }, (_, i) => {
    const x = i / 128;
    let sum = 0;
    for (const [value, n] of weights) sum += n * Math.exp(-.5 * ((x - value) / h) ** 2);
    return sum / (Math.sqrt(2 * Math.PI) * h * count);
  });
  const peak = Math.max(...bins.map(b => b.count), ...curve);
  const step = 10 ** Math.floor(Math.log10(Math.max(1, peak / 3)));
  const tick = Math.ceil(peak / (3 * step)) * step;
  const ticks = Array.from({length: Math.ceil(peak / tick) + 1}, (_, i) => i * tick);
  return { bins, curve, ticks, top: ticks.at(-1)! };
}

type Profile = ReturnType<typeof distributionProfile>;

function DistributionGuides({ profile, markers, formatCoordinate }: {
  profile: Profile; markers: Marker[]; formatCoordinate: DistributionProps['formatCoordinate'];
}) {
  const area = usePlotArea();
  if (!area?.width) return null;
  const { x, y, width, height } = area;
  const { curve, top } = profile;
  const axis = !curve.length ? [.5] : width < 465 ? [0,.5,1] : [0,.2,.4,.6,.8,1];
  // Recharts' category axis positions the histogram. The KDE is continuous:
  // indexing these 129 samples by the ten categories would truncate its tail.
  const path = curve.map((n,i) => (i ? 'L' : 'M') + (x + width * i / (curve.length - 1)).toFixed(2)
    + ',' + (y + height * (1 - n / top)).toFixed(2)).join('');
  const labels = markers.flatMap(({label, value, plot, outside}, i) => {
    if (plot == null) return [];
    const ratio = outside ? outside === '최저 미만' ? 0 : 1 : Math.min(1, Math.max(0, plot));
    const line = x + ratio * width;
    const text = label + ' ' + value + (outside ? ' · ' + outside : '');
    const size = Math.min(width, 16 + text.length * 9);
    const at = Math.max(x + size / 2, Math.min(x + width - size / 2, line));
    return [{ line, at, text, label, i, size, color: ['var(--chart-2)','var(--foreground)','var(--brand-ink)'][i],
      dash: ['5 3','2 3',undefined][i], row: 15 + i * 20, outside }];
  });
  return <g pointerEvents="none" className={styles.guides}>
    {path && <path data-density="true" d={path} stroke="var(--chart-2)" strokeWidth={2} fill="none" />}
    {labels.map(m => <g key={m.label} data-stat={m.label}>
      <line x1={m.line} x2={m.line} y1={m.row + 5} y2={m.outside ? y : y + height}
        stroke={m.color} strokeWidth={m.i === 2 ? 2 : 1.5} strokeDasharray={m.dash} />
      <circle cx={m.line} cy={y} r={m.i === 2 ? 4 : 3} fill={m.color} />
    </g>)}
    {labels.map(m => <text key={m.label} x={m.at} y={m.row} fill={m.color} fontWeight={m.i === 2 ? 700 : 500}
      textAnchor="middle" stroke="var(--background)" strokeWidth={4} paintOrder="stroke"
      textLength={m.text.length * 9 > width ? m.size : undefined} lengthAdjust="spacingAndGlyphs">{m.text}</text>)}
    {axis.map(v => <text key={v} x={x + v * width} y={y + height + 20} fill="var(--muted-foreground)"
      textAnchor={v === 0 ? 'start' : v === 1 ? 'end' : 'middle'}>{formatCoordinate(v)}</text>)}
  </g>;
}

export default function MetricDistribution({ data, markers, unit, formatCoordinate, formatDetailCoordinate, sourceSummary }: DistributionProps) {
  if (!data.length) return null;
  const profile = distributionProfile(data);
  const { bins, curve, ticks, top } = profile;
  return <div className={styles.distribution}>
    <div className={styles.key}>
      <span>구간별 관측일 수</span>
      {curve.length > 0 && <span className={styles.curve}>밀도 추정 곡선</span>}
      <span>단위 {unit}</span>
    </div>
    <ResponsiveContainer width="100%" height={276}>
      <ComposedChart data={bins} margin={{top:68, right:12, left:0, bottom:28}} barCategoryGap="6%">
        <XAxis dataKey="from" hide />
        <YAxis domain={[0, top]} ticks={ticks} width={44} tickLine={false} axisLine={false}
          tickFormatter={n => n.toLocaleString('ko-KR')} tick={{fill:'var(--muted-foreground)',fontSize:12}} />
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <Tooltip cursor={{fill:'var(--muted)'}} isAnimationActive={false} content={({active, payload}) => {
          const bin = payload?.[0]?.payload as Profile['bins'][number] | undefined;
          if (!active || !bin) return null;
          return <div className={styles.tooltip}>
            <div>{bins.length === 1 ? formatDetailCoordinate(.5) + unit
              : formatDetailCoordinate(bin.from) + ' ~ ' + formatDetailCoordinate(bin.to) + unit + (bin.to === 1 ? ' 이하' : ' 미만')}</div>
            <strong>{bin.count.toLocaleString('ko-KR')}일 · {(bin.count * 100 / data.length).toFixed(1)}%</strong>
          </div>;
        }} />
        <Bar dataKey="count" fill="var(--chart-3)" fillOpacity={.5} radius={[2,2,0,0]} isAnimationActive={false} />
        <DistributionGuides profile={profile} markers={markers} formatCoordinate={formatCoordinate} />
      </ComposedChart>
    </ResponsiveContainer>
    <p className={styles.summary}>{sourceSummary}{!curve.length && ' · 모든 관측값이 같습니다.'}</p>
  </div>;
}
