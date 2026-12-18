/** Detail OHLC and the exchange observations used to audit published ratios are
 * different series. Keep the latter out of chart/CSV close fields. */
type Price = {
  date: string;
  open?: string | null;
  high?: string | null;
  low?: string | null;
  close?: string | null;
  advOpen?: string | null;
  advHigh?: string | null;
  advLow?: string | null;
  advClose?: string | null;
  advSource?: string | null;
  volume?: string | null;
  fvolume?: string | null;
  transaction?: string | null;
  rate?: number | null;
};
type Capital = { date: string; shares?: string | bigint | null };

const positive = (value?: string | null) => value && Number.isFinite(+value) && +value > 0 ? value : null;

// The stored supplemental feed included non-regular closes in this window.
// Never substitute an unadjusted historical bar across a share-unit boundary.
const sessionStart = '2026-09-14';
const sessionEnd = '2026-10-16';

/** One security at a time, prices and capital in ascending business date order. */
export function adjustedDetailPrices(prices: readonly Price[], capital: readonly Capital[]) {
  const shares = new Map(capital.map(row => [row.date, row.shares == null ? null : String(row.shares)]));
  let stableFrom = '';
  // Restrict this exception to the audited window. A later change in share
  // count must not change the already published historical projection.
  const end = capital.findLastIndex(row => row.date <= sessionEnd);
  const anchor = capital[end];
  if (anchor?.shares && String(anchor.shares) !== '0') {
    for (let i = end; i >= 0 && capital[i].date >= sessionStart; i--) {
      if (String(capital[i].shares) !== String(anchor.shares)) break;
      stableFrom = capital[i].date;
    }
  }
  return prices.map(row => {
    const { date, volume, fvolume, transaction, rate } = row;
    const official = positive(row.close);
    const adjusted = positive(row.advClose);
    const traded = positive(volume) != null;
    const regular = adjusted && official && row.advSource === 'naver' && date >= sessionStart && date <= sessionEnd
      && stableFrom !== '' && date >= stableFrom && shares.has(date)
      && positive(row.open) && row.open === row.advOpen;
    const close = traded ? (regular ? official : adjusted) : null;
    const open = positive(regular ? row.open : row.advOpen);
    const high = positive(regular ? row.high : row.advHigh);
    const low = positive(regular ? row.low : row.advLow);
    const valid = close && open && high && low && +high >= Math.max(+open, +close) && +low <= Math.min(+open, +close);
    return {
      date, open: valid ? open : null, high: valid ? high : null, low: valid ? low : null, close,
      volume, fvolume, transaction, rate, shares: shares.get(date) ?? null,
      officialClose: row.close === close ? null : row.close ?? null,
    };
  });
}

export function withMemberCloses<T extends Capital>(capital: readonly T[], prices: readonly { date: string; close: string | null }[]) {
  const closes = new Map(prices.map(row => [row.date, row.close]));
  return capital.map(row => ({ ...row, adjustedClose: closes.get(row.date) ?? null }));
}
