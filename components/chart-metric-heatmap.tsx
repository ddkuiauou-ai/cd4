'use client';

import { memo, useEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { ResponsiveHeatMap, type ComputedCell, type CustomLayerProps, type HeatMapSerie } from '@nivo/heatmap';
import { formatInvestorNumber } from '@/lib/investor-number';
import { formatBusinessValue, formatCompactBusinessValue } from '@/lib/business-analysis';
import { DETAIL_METRICS, type DetailObservation } from '@/lib/detail-presentation';
import { heatmapLabelColor, heatmapTheme } from './chart-theme';
import styles from './chart-metric-analysis.module.css';

type Cell = { x: string; y: number | null; outside?: boolean };
interface MetricHeatmapProps {
  metric: 'per' | 'bps' | 'dps';
  data: HeatMapSerie<Cell, object>[];
  chartHeight: number;
  showLegend: boolean;
  formatValue: (value: number) => string;
  onPick: (month: string, year: string) => void;
  observations: ReadonlyMap<string, DetailObservation>;
}
const readableTheme = {
  ...heatmapTheme,
  text: { ...heatmapTheme.text, fontSize: 13 },
  axis: {
    ...heatmapTheme.axis,
    ticks: { text: { ...heatmapTheme.axis.ticks.text, fontSize: 13 } },
  },
  labels: { text: { fontSize: 13 } },
};

type Tooltip = {
  key: string; month: string; outside?: boolean; left: number; top: number; width: number; above: boolean;
  clearHighlight: () => void;
};

// Nivo mounts tooltips inside its horizontally scrolling canvas, where a rightmost
// cell can leave only a few pixels of space. Place one in viewport coordinates.
export function tooltipPosition(rect: DOMRect, viewport: number) {
  const width = Math.min(202, viewport - 32);
  const left = Math.max(16, Math.min(viewport - width - 16, rect.left + (rect.width - width) / 2));
  const above = rect.top > 202;
  return { left, top: above ? rect.top - 10 : rect.bottom + 10, width, above };
}

export default function MetricHeatmap(props: MetricHeatmapProps) {
  const [tip, setTip] = useState<Tooltip>();
  useEffect(() => {
    if (!tip) return;
    const close = () => { tip.clearHighlight(); setTip(undefined); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', key);
    };
  }, [tip]);

  const { label, unit } = DETAIL_METRICS[props.metric];
  const observation = tip && props.observations.get(tip.key);
  return <>
    <HeatmapGrid {...props} setTip={setTip} />
    {tip && createPortal(<div role="tooltip" className={styles.tooltip + ' ' + styles.heatmapTip}
      style={{ left:tip.left, top:tip.top, width:tip.width, transform:tip.above ? 'translateY(-100%)' : undefined }}>
      <div>{observation?.date ?? tip.month}</div>
      <strong>{label} {tip.outside ? '기간 밖' : observation?.value == null ? '미제공' : formatBusinessValue(observation.value) + unit}</strong>
    </div>, document.body)}
  </>;
}

// Moving the portal must not recreate all the month cells and color scales.
const HeatmapGrid = memo(function HeatmapGrid({ metric, data, formatValue, observations, onPick, chartHeight, showLegend, setTip }:
  MetricHeatmapProps & { setTip: (tip: Tooltip | undefined) => void }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!viewport.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);

  const years = [...new Set(data.flatMap(month => month.data.map(cell => cell.x)))].sort().reverse();
  // Nivo uses the first series for year order. Pad partial years separately from in-range gaps.
  const months = data.map(month => {
    const cells = new Map(month.data.map(cell => [cell.x, cell]));
    return { id: month.id, data: years.map(x => cells.get(x) ?? { x, y: null, outside: true }) };
  });
  const minChartWidth = Math.max(280, years.length * 66 + 80);
  const scrollable = width > 0 && width < minChartWidth;
  const { label, unit } = DETAIL_METRICS[metric];
  const id = (cell: Pick<ComputedCell<Cell>, 'serieId'|'data'>) => cell.serieId + '/' + cell.data.x;

  // Nivo's default mouseenter fires for every cell scrolled under a stationary
  // cursor. Use the same cell bounds and row/column highlight on actual motion.
  const interactions = ({ cells, activeCell, setActiveCell }: CustomLayerProps<Cell>) => {
    const show = (cell: ComputedCell<Cell>, event: MouseEvent) => {
      setActiveCell(cell);
      setTip({
        key: id(cell), month: cell.data.x + '년 ' + cell.serieId, outside: cell.data.outside,
        ...tooltipPosition(event.currentTarget.getBoundingClientRect(), window.innerWidth),
        clearHighlight: () => setActiveCell(null),
      });
    };
    return <g fill="transparent" cursor="pointer" onMouseLeave={() => {
      if (!activeCell) return;
      setActiveCell(null);
      setTip(undefined);
    }}>
      {cells.map(cell => <rect key={cell.id} x={cell.x - cell.width / 2} y={cell.y - cell.height / 2}
        width={cell.width} height={cell.height}
        onMouseMove={event => { if (activeCell?.id !== cell.id) show(cell, event); }}
        onClick={event => {
          show(cell, event);
          if (cell.value != null) onPick(cell.serieId, cell.data.x);
        }} />)}
    </g>;
  };

  return <div className={`${styles.heatmap} text-muted-foreground`}>
    {scrollable && <p className="mb-2 text-sm text-muted-foreground">좌우로 이동해 모든 연도의 기록을 확인하세요.</p>}
    <div ref={viewport} className="max-w-full overflow-x-auto" role="region" aria-label={label + ' 월별 기록 전체 연도'} tabIndex={scrollable ? 0 : undefined}>
      <div style={{ height: chartHeight, minWidth: minChartWidth }}>
        <ResponsiveHeatMap<Cell, object>
          // A padded month can become a value on expansion. Spring cannot
          // interpolate its inherited text colour (currentColor) into an RGB colour.
          animate={false}
          isInteractive={false}
          layers={['grid', 'axes', 'cells', 'legends', 'annotations', interactions]}
          theme={readableTheme}
          labelTextColor={cell => cell.value == null ? 'currentColor' : heatmapLabelColor(cell)}
          borderColor="transparent"
          label={cell => {
            if (cell.value == null) return cell.data.outside ? '' : '—';
            const value = observations.get(id(cell))?.value ?? null;
            return metric === 'bps' ? formatCompactBusinessValue(value) : formatInvestorNumber(value, unit);
          }}
          data={months}
          margin={{ top: 40, right: 20, bottom: showLegend ? 64 : 16, left: 48 }}
          valueFormat={formatValue}
          axisTop={{ tickRotation: 0, tickSize: 0, tickPadding: 8 }}
          axisLeft={{ tickSize: 0, tickPadding: 8 }}
          colors={metric === 'bps' ? { type: 'sequential', scheme: 'blues', minValue: 0, maxValue: 1 }
            : { type: 'diverging', scheme: 'red_yellow_blue', divergeAt: .5,
                minValue: metric === 'per' ? 1 : 0, maxValue: metric === 'per' ? 0 : 1 }}
          emptyColor="transparent"
          legends={showLegend ? [{
            anchor: 'bottom', translateX: 0, translateY: 28,
            length: Math.min(400, minChartWidth - 80), thickness: 8,
            direction: 'row', tickPosition: 'after', tickSize: 3,
            tickSpacing: 4, tickOverlap: false, tickFormat: formatValue,
            title: label + ' (' + unit + ')', titleAlign: 'start', titleOffset: 4,
          }] : []}
        />
      </div>
    </div>
  </div>;
});
