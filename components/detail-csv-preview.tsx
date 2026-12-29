import { csvCoverage, historyCsvColumns, historyCsvRows, type CsvCoverage } from "@/lib/csv/detail";
import { formatBusinessValue } from "@/lib/business-analysis";
import styles from "./detail-reading.module.css";
import { ChartWhenVisible } from "./detail-chart-visibility";
import { RecordLoading } from "./record-loading";
import type { DetailSurfaceProps } from "./detail-surface";

export function DetailCsvPreview({
  metric, companyPage, sourceHistory, prices, historyPending, historyError, deferredHistory, unitNote, coverage,
}: DetailSurfaceProps & { unitNote?: string; coverage?: CsvCoverage }) {
  if (historyError || deferredHistory?.pricesFailed) {
    return <p className="investor-muted">CSV 미리보기를 불러오지 못했습니다. 상단 CSV에서 다시 시도해 주세요.</p>;
  }
  const columns = historyCsvColumns(metric, companyPage);
  const range = coverage ?? csvCoverage(sourceHistory);
  const summary = range && <span><strong>전체 이력 CSV</strong> · {range.count.toLocaleString('ko-KR')}행
    <small>{range.start} ~ {range.end} · {columns.join(' / ')}</small>
  </span>;
  if (historyPending || deferredHistory?.pricesPending) {
    const pending = <p id="history-preview" className={styles.csv} aria-busy="true">
      {summary}<RecordLoading label="CSV 미리보기를 준비하고 있어요." />
    </p>;
    if (!deferredHistory) return pending;
    return <ChartWhenVisible fallback={pending} onApproach={() => {
      if (historyPending) deferredHistory.request();
      if (deferredHistory.pricesPending) deferredHistory.requestPrices();
    }}>{pending}</ChartWhenVisible>;
  }
  const sample = sourceHistory.slice(-3);
  const days = new Set(sample.map(row => row.date));
  const rows = historyCsvRows({ metric, companyPage, sourceHistory: sample, prices: prices.filter(row => days.has(row.date)) });
  if (!rows.length) return <p className="investor-muted">미리 볼 이력이 없습니다.</p>;
  return <details id="history-preview" className={styles.csv}>
    <summary>
      {summary}
      <span className={styles.preview}>최근 {rows.length}행 보기</span>
    </summary>
    <div className="detail-table-scroll">
      <table className="investor-table">
        <caption className="sr-only">CSV 미리보기 · 최근 {rows.length}행</caption>
        <thead><tr>{columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.날짜}>
          <th scope="row">{row.날짜}</th>
          <td>{formatBusinessValue(row[columns[1]])}</td>
          <td>{formatBusinessValue(row[columns[2]])}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="investor-muted">
      상단 CSV에서 차트 기간과 관계없이 {companyPage ? "기업의" : "선택한 상장 기간의"} 전체 이력을 내려받아 엑셀에서 열 수 있습니다.
      {" "}{unitNote || "지표는 당시 공개값입니다."} {companyPage ? "부분 합계와 " : ""}미제공 값은 빈칸으로 저장합니다.
    </p>
  </details>;
}
