import {
  CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries, TickMarkType,
  createChart, type IPanePrimitivePaneView, type Logical, type LogicalRange, type MouseEventParams, type Time,
} from "lightweight-charts";
import { formatBusinessValue, type BusinessValue } from "@/lib/business-analysis";
import { readChartColors } from "./chart-theme";
import { centerDay, visibleDays, type CandleData, type PriceMark, type PriceRange } from "./chart-candlestick-data";

const priceFormatter = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });
const volumeFormatter = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 });

function volumeLabel(value: number) {
  if (value < 0) return "";
  if (value >= 100_000_000) return volumeFormatter.format(value / 100_000_000) + "억";
  if (value >= 10_000) return volumeFormatter.format(value / 10_000) + "만";
  return volumeFormatter.format(value);
}

function timeLabel(time: Time) {
  if (typeof time === "string") return time;
  if (typeof time === "number") return "";
  return [time.year, String(time.month).padStart(2, "0"), String(time.day).padStart(2, "0")].join("-");
}

function layer(
  order: "top" | "bottom",
  paint: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
): IPanePrimitivePaneView {
  return {
    zOrder: () => order,
    renderer: () => ({
      draw: target => target.useMediaCoordinateSpace(({ context, mediaSize }) => {
        context.save();
        paint(context, mediaSize.width, mediaSize.height);
        context.restore();
      }),
    }),
  };
}

interface Callbacks {
  onInspect: (day?: string) => void;
  onChoose: (day: string) => void;
  onRange: (range: PriceRange) => void;
}

export function createCandlePlot(container: HTMLElement, interactive: boolean, callbacks: Callbacks) {
  let colors = readChartColors();
  const chart = createChart(container, {
    layout: {
      textColor: colors.foreground, fontSize: 11,
      background: { type: ColorType.Solid, color: "transparent" },
      panes: { separatorColor: colors.border, separatorHoverColor: colors.muted, enableResize: false },
    },
    grid: { horzLines: { color: colors.border }, vertLines: { visible: false } },
    leftPriceScale: { visible: false },
    rightPriceScale: { borderColor: colors.border, scaleMargins: { top: .15, bottom: .12 } },
    timeScale: {
      borderColor: colors.border, timeVisible: false, secondsVisible: false,
      rightOffset: 0, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true,
      minBarSpacing: .01, enableConflation: true, tickMarkMaxCharacterLength: 7,
      tickMarkFormatter(time: Time, type: TickMarkType) {
        const date = timeLabel(time);
        if (type === TickMarkType.Year) return date.slice(0, 4);
        if (type === TickMarkType.Month) return date.slice(2, 7).replace("-", ".");
        return date.slice(5).replace("-", ".");
      },
    },
    localization: { locale: "ko-KR", timeFormatter: timeLabel },
    crosshair: { mode: CrosshairMode.Normal },
    handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
    handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
    autoSize: true,
  });
  const scale = chart.timeScale();
  const priceOptions = {
    priceLineVisible: false, lastValueVisible: false,
    priceFormat: { type: "custom" as const, minMove: 1, formatter: priceFormatter.format },
  };
  const candleColors = () => ({
    upColor: colors.up, downColor: colors.down, borderUpColor: colors.up,
    borderDownColor: colors.down, wickUpColor: colors.up, wickDownColor: colors.down,
  });
  const candles = chart.addSeries(CandlestickSeries, { ...priceOptions, ...candleColors() });
  const averages = (["average5", "average10"] as const).map(key => ({
    key,
    series: chart.addSeries(LineSeries, {
      ...priceOptions, color: key === "average5" ? colors.average : colors.muted,
      lineWidth: 1, crosshairMarkerVisible: false,
    }),
  }));
  const closes = chart.addSeries(LineSeries, {
    ...priceOptions, color: colors.line, pointMarkersVisible: true, pointMarkersRadius: 2,
    crosshairMarkerVisible: false,
  });

  // Keep the volume pane alive when the available quote data changes (5.4).
  const volumePane = chart.addPane();
  volumePane.setStretchFactor(.31);
  const volume = volumePane.addSeries(HistogramSeries, {
    color: colors.volume, priceLineVisible: false, lastValueVisible: false,
    priceFormat: { type: "custom", minMove: 1, formatter: volumeLabel },
  });
  volume.priceScale().applyOptions({ scaleMargins: { top: .2, bottom: .09 } });

  let data: CandleData | undefined;
  let requested: PriceRange | undefined;
  let cursor: number | undefined;
  let cursorDay: string | undefined;
  let cursorPrice: BusinessValue | undefined;
  let redraw: (() => void) | undefined;
  let marks: PriceMark[] = [];
  let pendingPick: number | undefined;
  let pendingRange: number | undefined;
  let multiTouch = false;

  // Logical indices belong to the active bar interval, including whitespace.
  const xAt = (index: number) => scale.logicalToCoordinate(index as Logical);
  const yAt = (price: number) => candles.priceToCoordinate(price) ?? closes.priceToCoordinate(price);

  let drag: { anchor: number; x: number } | undefined;
  function dragRange() {
    if (!drag || !data) return;
    const a = scale.coordinateToLogical(drag.anchor), b = scale.coordinateToLogical(drag.x);
    if (a == null || b == null || Math.abs(drag.x - drag.anchor) < 5) return;
    const from = Math.max(0, Math.round(Math.min(a, b)));
    const to = Math.min(data.days.length - 1, Math.round(Math.max(a, b)));
    return from < to ? { from, to } : undefined;
  }
  // Draw a band only while the user is choosing a zoom window. The ordinary
  // chart surface is transparent, even when analysis and price ranges differ.
  const zoomBand = layer("top", (ctx, width, height) => {
    if (!drag || !data) return;
    const left = Math.min(drag.anchor, drag.x), span = Math.abs(drag.x - drag.anchor);
    ctx.fillStyle = colors.line;
    ctx.globalAlpha = .14;
    ctx.fillRect(left, 0, span, height);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colors.line;
    ctx.strokeRect(left, 0, span, height);
    const range = dragRange();
    if (!range) return;
    const first = data.days[range.from], last = data.days[range.to];
    const text = (first.firstDate ?? first.time) + " ~ " + (last.lastDate ?? last.time);
    ctx.font = "600 12px sans-serif";
    const size = ctx.measureText(text).width;
    if (size + 12 > width) return;
    const x = Math.max(6, Math.min(width - size - 6, left + (span - size) / 2));
    ctx.fillStyle = colors.background;
    ctx.fillRect(x - 5, 4, size + 10, 22);
    ctx.fillStyle = colors.foreground;
    ctx.fillText(text, x, 19);
  });
  const annotations = layer("top", (ctx, width, height) => {
    if (!data || width < 50) return;
    if (cursor != null && data.days[cursor]) {
      const x = xAt(cursor);
      if (x != null && x >= -1 && x <= width + 1) {
        const xx = Math.max(1, Math.min(width - 1, x));
        ctx.strokeStyle = colors.average;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(xx, 0);
        ctx.lineTo(xx, height);
        ctx.stroke();
        ctx.setLineDash([]);
        const close = cursorPrice === undefined ? data.days[cursor].close : cursorPrice;
        const y = close == null ? null : yAt(Number(close));
        if (y != null) {
          ctx.fillStyle = colors.average;
          ctx.strokeStyle = colors.background;
          ctx.beginPath();
          ctx.arc(xx, y, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    ctx.font = "500 11px sans-serif";
    const drawn: { x: number; right: number; y: number }[] = [];
    marks.forEach(({ index, value, label }, n) => {
      const x = xAt(index);
      const y = yAt(Number(value));
      if (x == null || y == null || x < -1 || x > width + 1 || y < 0 || y > height) return;
      const text = label + " " + formatBusinessValue(value);
      const size = ctx.measureText(text).width;
      if (size > width - 8) return;
      const tx = Math.max(4, Math.min(width - size - 4, n === 2 ? x - size - 9 : x - size / 2));
      const offsets = n === 0 ? [18, -9] : n === 1 ? [-9, 18] : [4, 21, -13, 38, -30];
      const ty = offsets.map(offset => y + offset).find(pos => pos >= 13 && pos <= height - 5 &&
        !drawn.some(box => tx + size + 5 >= box.x && tx <= box.right + 5 && Math.abs(pos - box.y) < 16));
      if (ty == null) return;
      drawn.push({ x: tx, right: tx + size, y: ty });
      const color = n === 0 ? colors.down : n === 1 ? colors.up : colors.average;
      if (index !== cursor || n !== 2) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, 2.75, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = colors.background;
      ctx.fillRect(tx - 2, ty - 11, size + 4, 14);
      ctx.fillStyle = color;
      ctx.fillText(text, tx, ty);
    });
  });

  function show(range: PriceRange) {
    if (!data?.days.length) return;
    if (range.from === range.to) {
      scale.setVisibleLogicalRange({ from: range.from - .5, to: range.to + .5 });
    } else {
      scale.setVisibleLogicalRange(range);
    }
  }

  function handleRange(next: LogicalRange | null) {
    if (!next || !data) return;
    const span = visibleDays(next, data.days.length);
    if (span.from > span.to) return;
    if (pendingRange !== undefined) cancelAnimationFrame(pendingRange);
    pendingRange = requestAnimationFrame(() => callbacks.onRange(span));
  }

  // Lightweight Charts may also emit a tap when the first contact of a
  // pinch lifts. Ignore that tap until a new, independent gesture starts.
  function touchStart(event: TouchEvent) {
    multiTouch = event.touches.length > 1;
    if (multiTouch) window.clearTimeout(pendingPick);
  }

  // Only an explicit Shift + left mouse drag over a plot is intercepted.
  function dragStart(event: MouseEvent) {
    multiTouch = false;
    if (!event.shiftKey || event.button !== 0 || !data || drag) return;
    const rect = container.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    if (x < 0 || x >= scale.width() || y < 0 || y >= rect.height - scale.height()) return;
    event.stopPropagation();
    event.preventDefault();
    window.clearTimeout(pendingPick);
    callbacks.onInspect();
    drag = { anchor: x, x };
    window.addEventListener("mousemove", dragMove, true);
    window.addEventListener("mouseup", dragEnd, true);
    window.addEventListener("blur", cancelDrag);
    window.addEventListener("keydown", onEscape);
  }
  function dragMove(event: MouseEvent) {
    if (!drag) return;
    event.stopPropagation();
    event.preventDefault();
    drag.x = Math.min(scale.width() - 1, Math.max(0, event.clientX - container.getBoundingClientRect().left));
    redraw?.();
  }
  function dragEnd(event: MouseEvent) {
    dragMove(event);
    const range = dragRange();
    cancelDrag();
    if (range) show(range);
  }
  function onEscape(event: KeyboardEvent) {
    if (event.key === "Escape") cancelDrag();
  }
  function cancelDrag() {
    if (!drag) return;
    drag = undefined;
    window.removeEventListener("mousemove", dragMove, true);
    window.removeEventListener("mouseup", dragEnd, true);
    window.removeEventListener("blur", cancelDrag);
    window.removeEventListener("keydown", onEscape);
    redraw?.();
  }

  function dayAt(event: MouseEventParams) {
    return event.logical == null ? undefined : data?.days[event.logical]?.time;
  }
  function handleCrosshairMove(event: MouseEventParams) {
    callbacks.onInspect(event.point && event.sourceEvent ? dayAt(event) : undefined);
  }
  function handleClick(event: MouseEventParams) {
    if (multiTouch) return;
    const time = dayAt(event);
    if (!time) return;
    window.clearTimeout(pendingPick);
    // Preview the bar immediately. A double-tap can still reset the chart
    // throughout the library's 500 ms window and should not change the date.
    callbacks.onInspect(time);
    pendingPick = window.setTimeout(() => callbacks.onChoose(time), 500);
  }
  function showAll() {
    window.clearTimeout(pendingPick);
    callbacks.onInspect();
    if (data?.days.length) show({ from: 0, to: data.days.length - 1 });
  }
  function handleDoubleClick() {
    if (!multiTouch) showAll();
  }

  if (interactive) {
    const pricePane = chart.panes()[0];
    pricePane.setStretchFactor(1);
    const views = [annotations, zoomBand];
    pricePane.attachPrimitive({
      paneViews: () => views,
      attached: ({ requestUpdate }) => { redraw = requestUpdate; },
    });
    chart.subscribeClick(handleClick);
    container.addEventListener("mousedown", dragStart, true);
    container.addEventListener("touchstart", touchStart, { capture: true, passive: true });
    chart.subscribeDblClick(handleDoubleClick);
    scale.subscribeVisibleLogicalRangeChange(handleRange);
  }
  chart.subscribeCrosshairMove(handleCrosshairMove);

  function load(next: CandleData, range: PriceRange, date: string, selectedClose?: BusinessValue) {
    const previousDay = cursorDay;
    const first = !data;
    const switched = data && data.interval !== next.interval;
    const changedInterval = !requested || requested.from !== range.from || requested.to !== range.to
      || data?.days[requested.from]?.time !== next.days[range.from]?.time
      || data?.days[requested.to]?.time !== next.days[range.to]?.time;
    const viewport = interactive ? scale.getVisibleLogicalRange() : null;
    let keep: PriceRange | undefined;
    if (switched && data && viewport && requested) {
      const span = visibleDays(viewport, data.days.length);
      const a = data.days[span.from], b = data.days[span.to];
      if (a && b && (span.from !== requested.from || span.to !== requested.to)) {
        const from = next.index.get(a.firstDate ?? a.time), to = next.index.get(b.lastDate ?? b.time);
        if (from != null && to != null) keep = { from, to };
      }
    }
    const nextCursor = next.index.get(date);
    // Picking a day reached by panning may widen the *metric* period to all.
    // Leave the user's price zoom in place when the picked day is already in view.
    const pickedOutside = requested && viewport && nextCursor != null && previousDay !== date &&
      nextCursor < requested.from && range.from === 0 && nextCursor >= viewport.from && nextCursor <= viewport.to;
    if (data !== next) {
      cancelDrag();
      if (pendingRange !== undefined) cancelAnimationFrame(pendingRange);
      data = next;
      const { days, hasCandles, hasVolume } = next;
      // Whitespace entries retain the genuine trading date without synthesizing OHLC.
      candles.setData(days.map(({ time, complete, open, high, low, close }) => complete
        ? { time, open: Number(open), high: Number(high), low: Number(low), close: Number(close) }
        : { time }));
      closes.applyOptions({ lineVisible: !hasCandles && days.every(day => day.close != null) });
      closes.setData(days.map(({ time, complete, close }) =>
        complete || close == null ? { time }
          : { time, value: Number(close) }));
      for (const { key, series } of averages) {
        series.setData(days.map((day, index) => day[key] == null ? { time: day.time } : {
          time: day.time, value: Number(day[key]),
          color: days[index + 1] && days[index + 1][key] == null ? "transparent" : undefined,
        }));
      }
      volume.setData(hasVolume ? days.map(({ time, volume }) =>
        volume == null ? { time } : { time, value: Number(volume) }) : []);
      // A cached pre-5.4 chart can still draw the data without pane visibility controls.
      if (interactive) volumePane.setVisible?.(hasVolume);
    }
    requested = range;
    cursor = nextCursor;
    cursorDay = date;
    cursorPrice = selectedClose;
    if (first || switched || (changedInterval && !pickedOutside)) {
      window.clearTimeout(pendingPick);
      if (interactive) show(keep ?? range);
      else scale.setVisibleRange({ from: next.days[range.from].time, to: next.days[range.to].time });
    } else if (viewport && cursor != null && previousDay !== date) {
      const previous = visibleDays(viewport, next.days.length);
      const centered = centerDay(previous, cursor, next.days.length);
      if (centered !== previous) show(centered);
    }
    redraw?.();
  }

  function theme() {
    colors = readChartColors();
    chart.applyOptions({
      layout: {
        textColor: colors.foreground,
        background: { type: ColorType.Solid, color: "transparent" },
        panes: { separatorColor: colors.border, separatorHoverColor: colors.muted },
      },
      grid: { horzLines: { color: colors.border }, vertLines: { color: colors.border } },
      leftPriceScale: { borderColor: colors.border }, rightPriceScale: { borderColor: colors.border },
      timeScale: { borderColor: colors.border },
      crosshair: {
        horzLine: { color: colors.muted, labelBackgroundColor: colors.muted },
        vertLine: { color: colors.muted, labelBackgroundColor: colors.muted },
      },
    });
    candles.applyOptions(candleColors());
    closes.applyOptions({ color: colors.line });
    for (const { key, series } of averages) series.applyOptions({ color: key === "average5" ? colors.average : colors.muted });
    volume.applyOptions({ color: colors.volume });
    redraw?.();
  }

  return {
    load, show, showAll, theme,
    annotate(next: PriceMark[]) { marks = next; redraw?.(); },
    dispose() {
      window.clearTimeout(pendingPick);
      if (pendingRange !== undefined) cancelAnimationFrame(pendingRange);
      if (interactive) {
        cancelDrag();
        container.removeEventListener("mousedown", dragStart, true);
        container.removeEventListener("touchstart", touchStart, true);
        scale.unsubscribeVisibleLogicalRangeChange(handleRange);
        chart.unsubscribeClick(handleClick);
        chart.unsubscribeDblClick(handleDoubleClick);
      }
      chart.unsubscribeCrosshairMove(handleCrosshairMove);
      chart.remove();
    },
  };
}
