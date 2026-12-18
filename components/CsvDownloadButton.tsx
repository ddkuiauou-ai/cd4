"use client";

import { useState, type MouseEvent } from "react";
import { Download, FileDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import { readRankingCsvMetadata, readRankingCsvResponseMetadata, serializeCsvRows } from "@/lib/csv/ranking";
import type { StaticCsvSource } from "@/lib/static-build/types";
import {
  getRankingDownloadFilename,
  getRankingDownloadUrl,
  type RankingDownloadMetric,
  type RankingDownloadScope,
} from "@/lib/ranking-download";

// The file now contains only investor columns. Verify its immutable URL before trusting the manifest's revision.
async function readRankingBody(response: Response, staticSource?: StaticCsvSource) {
  const hash = staticSource?.url.match(/\/([a-f0-9]{16,64})\.csv$/)?.[1];
  if (!hash) return response.text();
  const bytes = await response.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (!Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("").startsWith(hash)) {
    throw new Error("정적 순위 파일과 공개된 자료가 일치하지 않습니다.");
  }
  return new TextDecoder().decode(bytes);
}

function downloadCSV(csvString: string, filename: string) {
  const blob = new Blob(["\uFEFF" + csvString.replace(/^\uFEFF/, "")], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export interface CsvDownloadButtonProps {
  data?: readonly Record<string, unknown>[];
  loadData?: () => Promise<readonly Record<string, unknown>[]>;
  filename?: string;
  className?: string;
  label?: string;
  buttonText?: string;
  compact?: boolean;
  historyFeedback?: "inline" | "toast";
  scope?: RankingDownloadScope;
  metric?: RankingDownloadMetric;
  expectedDate?: string | null;
  expectedTotalCount?: number;
  revision?: string | null;
  scopeKey?: string;
  refreshHref?: string;
  staticSource?: StaticCsvSource;
}

export function CsvDownloadButton({
  data, loadData, filename = "data.csv", className, label = "CSV 다운로드", buttonText, compact = false, historyFeedback = "inline",
  scope, metric, expectedDate, expectedTotalCount,
  revision, scopeKey = "krx-all", refreshHref, staticSource,
}: CsvDownloadButtonProps) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);
  const [hasNewBasis, setHasNewBasis] = useState(false);
  const isRanking = scope !== undefined && metric !== undefined;
  const HistoryIcon = compact ? FileDown : Download;
  const href = isRanking ? staticSource?.url ?? getRankingDownloadUrl(scope, metric, { revision, scopeKey }) : undefined;

  const handleRankingDownload = async (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    if (isDownloading || !href || !scope || !metric) return;
    setIsDownloading(true);
    setHasError(false);
    setHasNewBasis(false);
    setMessage("전체 순위 CSV를 준비하고 있어요.");
    try {
      const response = await fetch(href, { cache: staticSource ? "force-cache" : "no-store" });
      if (response.status === 409) {
        setHasError(true); setHasNewBasis(true); setMessage("순위 자료가 갱신되었습니다. 최신 자료를 확인한 뒤 다시 내려받아 주세요."); return;
      }
      if (response.status === 404) {
        setHasError(true); setMessage("이 순위는 아직 공개되지 않아 내려받을 수 없습니다."); return;
      }
      if (!response.ok) throw new Error("CSV 요청에 실패했습니다.");
      const csv = await readRankingBody(response, staticSource);
      const metadata = staticSource ? readRankingCsvMetadata(csv, staticSource.metadata) : readRankingCsvResponseMetadata(csv, response.headers);
      if (staticSource && (Object.keys(staticSource.metadata) as (keyof typeof metadata)[])
        .some(key => metadata[key] !== staticSource.metadata[key])) {
        throw new Error("정적 순위 파일의 공개 기준이 일치하지 않습니다.");
      }
      if (metadata.scope !== scope || metadata.metric !== metric || metadata.scopeKey !== scopeKey) {
        throw new Error("요청한 지표와 파일의 범위가 일치하지 않습니다.");
      }
      if (revision && metadata.revision !== revision) {
        setHasError(true); setHasNewBasis(true); setMessage("화면과 파일의 자료가 다릅니다. 최신 자료에서 다시 내려받아 주세요."); return;
      }
      const changed = (expectedTotalCount != null && expectedTotalCount !== metadata.totalCount)
        || Boolean(expectedDate && expectedDate !== metadata.referenceDate);
      setHasNewBasis(changed);
      downloadCSV(csv, metadata.filename);
      setMessage(`다운로드 시작 · 전체 ${metadata.totalCount.toLocaleString("ko-KR")}행 · 기준일 ${metadata.referenceDate}`
        + (changed ? " · 화면의 기준일이나 행 수가 달라요." : ""));
    } catch {
      setHasError(true);
      setMessage("CSV를 내려받지 못했어요. 다시 눌러 시도해 주세요.");
    } finally {
      setIsDownloading(false);
    }
  };

  const handleHistoryDownload = async () => {
    if (isDownloading || (!data?.length && !loadData)) return;
    if (loadData) setIsDownloading(true);
    let description: string;
    let failed = false;
    try {
      const records = data ?? await loadData?.();
      if (!records?.length) throw new Error("내려받을 이력이 없습니다.");
      downloadCSV(serializeCsvRows(records), filename);
      description = `다운로드 시작 · 전체 ${records.length.toLocaleString("ko-KR")}행`;
    } catch {
      failed = true;
      description = "CSV를 내려받지 못했어요. 다시 눌러 시도해 주세요.";
    } finally {
      if (loadData) setIsDownloading(false);
    }
    if (historyFeedback === "toast") {
      toast({ description, variant: failed ? "destructive" : undefined });
    } else {
      setHasError(failed);
      setMessage(description);
    }
  };

  return (
    <div className="flex flex-col items-start gap-1.5">
      {isRanking && href ? (
        <Button asChild variant="outline" size="sm" className={cn("min-h-10", className)}>
          <a
            href={href}
            download={getRankingDownloadFilename(scope, metric, expectedDate)}
            aria-disabled={isDownloading}
            aria-busy={isDownloading}
            onClick={(event) => void handleRankingDownload(event)}
          >
            {isDownloading ? <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" /> : <Download aria-hidden="true" className="mr-2 h-4 w-4" />}
            {isDownloading ? "준비 중…" : "전체 순위 CSV"}
          </a>
        </Button>
      ) : (
        <Button
          type="button"
          onClick={handleHistoryDownload}
          disabled={isDownloading || (!data?.length && !loadData)}
          aria-busy={isDownloading || undefined}
          variant="outline"
          size="sm"
          aria-label={buttonText || compact ? label : undefined}
          title={compact ? label : undefined}
          className={cn(compact ? "min-h-11 gap-1.5 px-2.5 [--detail-history-action-min-height:44px]" : "min-h-10", className)}
        >
          {isDownloading ? <Loader2 aria-hidden="true" className={cn("size-4 animate-spin motion-reduce:animate-none", !compact && "mr-2")} />
            : <HistoryIcon aria-hidden="true" className={cn("size-4", !compact && "mr-2")} />}
          {buttonText ?? label}
        </Button>
      )}
      {(message || isRanking) && (
        <p role="status" aria-live="polite" className={cn("max-w-72 text-xs leading-relaxed", hasError ? "text-destructive" : "text-muted-foreground", !message && "sr-only")}>
          {message}
          {hasNewBasis && <a href={refreshHref ?? (scope === "company" ? "/marketcaps" : `/${metric}?scope=${encodeURIComponent(scopeKey)}`)} className="ml-2 rounded-sm text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">최신 자료 보기</a>}
        </p>
      )}
    </div>
  );
}
