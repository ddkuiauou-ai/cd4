import { metricColumn, companyMarketcapColumn } from "./metric";
import { businessDate } from "../data/dto";
import {
  getRankingDownloadFilename,
  getRankingDownloadUrl,
  type RankingDownloadMetric,
  type RankingDownloadScope,
} from "../ranking-download";

export interface RankingExportRow {
  currentRank: number | null;
  securityId: string | null;
  name: string;
  ticker: string;
  exchange: string;
  value: number | string | null;
  metricDate: string | null;
  close: string | null;
}

export interface RankingExportSnapshot {
  scope: RankingDownloadScope;
  metric: RankingDownloadMetric;
  rankDate: string | null;
  referenceDate: string | null;
  generatedAt: string;
  totalCount: number;
  rows: RankingExportRow[];
  state?: "published" | "unpublished";
  revisionChanged?: boolean;
  publicationKey?: string | null;
  scopeKey?: string;
  revision?: string | null;
  calculationId?: string | null;
}

export function rankingColumns(scope: RankingDownloadScope, metric: RankingDownloadMetric) {
  getRankingDownloadUrl(scope, metric);
  return scope === "company"
    ? ["순위", "대표 종목코드", "시장", "기업명", companyMarketcapColumn, "대표 종목 기준일 종가(원)"]
    : ["순위", "종목코드", "시장", "종목명", metricColumn[metric], "기준일 종가(원)"];
}

export function csvDate(value: Date | string | null | undefined): string | null {
  return businessDate(value);
}

export function escapeCsvValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" && !Number.isFinite(value)) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// Shared with detail-history downloads; callers can supply a stable column order.
export function serializeCsvRows(
  rows: readonly Record<string, unknown>[],
  columns: readonly string[] = rows.length ? Object.keys(rows[0]) : [],
): string {
  if (!rows.length || !columns.length) return "";
  return [
    columns.map(escapeCsvValue).join(","),
    ...rows.map((row) => columns.map((column) => escapeCsvValue(row[column])).join(",")),
  ].join("\n");
}

export function serializeRankingCsv(snapshot: RankingExportSnapshot): string {
  const columns = rankingColumns(snapshot.scope, snapshot.metric);
  if (snapshot.totalCount !== snapshot.rows.length) {
    throw new Error("내려받을 순위 데이터가 없거나 행 개수가 일치하지 않습니다.");
  }
  // Keep the Excel text prefix for stock identifiers, including leading zeroes.
  const lines = snapshot.rows.map(row => [
    row.currentRank, row.ticker ? "'" + row.ticker : null, row.exchange, row.name, row.value, row.close,
  ].map(escapeCsvValue).join(","));
  return "\uFEFF" + [columns.join(","), ...lines].join("\n");
}

export function parseCsvRecords(csv: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  const text = csv.replace(/^\uFEFF/, "");
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && character === ",") {
      record.push(field);
      field = "";
    } else if (!quoted && (character === "\n" || character === "\r")) {
      record.push(field);
      records.push(record);
      record = [];
      field = "";
      if (character === "\r" && text[index + 1] === "\n") index += 1;
    } else {
      field += character;
    }
  }
  if (quoted) throw new Error("CSV 인용 부호가 닫히지 않았습니다.");
  if (field || record.length) {
    record.push(field);
    records.push(record);
  }
  return records;
}

export interface RankingCsvMetadata {
  scope: RankingDownloadScope;
  metric: RankingDownloadMetric;
  referenceDate: string | null;
  rankDate: string | null;
  generatedAt: string;
  totalCount: number;
  filename: string;
  scopeKey: string;
  revision: string | null;
  calculationId: string | null;
}

// Keep revision, scope and calculation identifiers in the snapshot metadata, outside the investor's six columns.
export function readRankingCsvMetadata(csv: string, basis: Omit<RankingCsvMetadata, "filename">): RankingCsvMetadata {
  if (!basis?.generatedAt || !basis.revision || !basis.calculationId || !basis.scopeKey
    || !basis.referenceDate || csvDate(basis.referenceDate) !== basis.referenceDate || basis.rankDate !== basis.referenceDate) {
    throw new Error("순위 CSV의 공개 기준 정보를 확인할 수 없습니다.");
  }
  const expected = rankingColumns(basis.scope, basis.metric);
  const [header, ...rows] = parseCsvRecords(csv);
  if (header?.length !== expected.length || expected.some((field, index) => field !== header[index])) {
    throw new Error("전체 순위 CSV 형식이 올바르지 않습니다.");
  }
  if (rows.length !== basis.totalCount || rows.some(row => row.length !== expected.length)) {
    throw new Error("전체 순위 CSV의 행 개수나 기준 정보가 일치하지 않습니다.");
  }
  return { ...basis, filename: getRankingDownloadFilename(basis.scope, basis.metric, basis.referenceDate) };
}

export function readRankingCsvResponseMetadata(csv: string, headers: Pick<Headers, "get">): RankingCsvMetadata {
  const rowCount = headers.get("X-Ranking-Row-Count");
  return readRankingCsvMetadata(csv, {
    scope: headers.get("X-Ranking-Scope") as RankingDownloadScope,
    metric: headers.get("X-Ranking-Metric") as RankingDownloadMetric,
    scopeKey: headers.get("X-Ranking-Scope-Key") ?? "",
    referenceDate: headers.get("X-Ranking-Reference-Date"),
    rankDate: headers.get("X-Ranking-Reference-Date"),
    generatedAt: headers.get("X-Ranking-Published-At") ?? headers.get("X-Ranking-Generated-At") ?? "",
    totalCount: rowCount && /^\d+$/.test(rowCount) ? Number(rowCount) : -1,
    revision: headers.get("X-Ranking-Revision"),
    calculationId: headers.get("X-Ranking-Calculation-Id"),
  });
}
