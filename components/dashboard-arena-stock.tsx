import { SiteDocumentLink as Link } from "@/components/site-document-link";
import { formatBusinessValue } from "@/lib/business-analysis";
import type { ArenaEntry, ArenaQuote } from "@/lib/dashboard-arena";
import { formatRankingRate } from "@/lib/ranking-view";
import CompanyLogo from "./CompanyLogo";
import styles from "./dashboard-arena.module.css";

export function rateTone(rate: number | null) {
  return rate == null || rate === 0 ? undefined : rate > 0 ? styles.up : styles.down;
}

export function Name({ entry, size = 24 }: { entry: Pick<ArenaEntry, "href" | "name" | "logoKey">; size?: number }) {
  const content = <><CompanyLogo logoKey={entry.logoKey} size={size} /><span>{entry.name}</span></>;
  return entry.href ? <Link href={entry.href} className={styles.stockName}>{content}</Link>
    : <span className={styles.stockName}>{content}</span>;
}

export function Quote({ quote, date }: { quote?: ArenaQuote; date?: string | null }) {
  if (!quote || (date && quote.priceDate !== date)) return <span className={styles.muted}>종가 정보 없음</span>;
  return <span className={styles.quote}>
    {quote.close == null ? "종가 정보 없음" : `${formatBusinessValue(quote.close)}원`}
    {quote.rate != null && <span className={rateTone(quote.rate)}>{formatRankingRate(quote.rate)}</span>}
  </span>;
}
