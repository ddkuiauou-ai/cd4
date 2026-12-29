import { connection } from "next/server";
import { notFound } from "next/navigation";
import type { RankingMetric, RankingSearch } from "@/lib/ranking-view";
import { RankingPageView } from "./ranking-page-view";
import { isStaticBuild, getStaticRankingManifest } from "@/lib/static-build/server";
import { StaticRankingPage } from "./static-ranking-page";
import { rankingManifestForPage } from "@/lib/static-ranking";
import { rankingPage, rankingStructuredData } from "@/lib/ranking-structured-data";
import { prepareRankingTableRow } from "@/lib/ranking-quote-layout";
import { jsonLd } from "@/lib/structured-data";

export async function PublishedRankingPage({ metric = "marketcap", company = false, page = 1, search = {}, documentScope }: {
  metric?: RankingMetric; company?: boolean; page?: number; search?: RankingSearch; documentScope?: string;
}) {
  if (!isStaticBuild()) await connection();
  if (!Number.isSafeInteger(page) || page < 1) notFound();
  const expectedRevision = typeof search.revision === "string" ? search.revision : undefined;
  const scopeKey = documentScope ?? (!company && typeof search.scope === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(search.scope) ? search.scope : "krx-all");
  const { snapshot, marketCsv, rows, scope } = await rankingPage(metric, company, page, scopeKey, expectedRevision);
  const manifest = isStaticBuild() ? await getStaticRankingManifest(metric, scope) : undefined;
  if (documentScope && (manifest ? !Object.hasOwn(manifest.scopes, documentScope) || manifest.scopes[documentScope].state !== "published"
    : snapshot.state !== "published")) notFound();
  const totalPages = manifest && !documentScope ? Math.max(1, ...Object.values(manifest.scopes).map(entry => entry.totalPages))
    : Math.max(1, snapshot.totalPages);
  if (!snapshot.revisionChanged && page > totalPages) notFound();
  const ranking = { rows, metric, scope,
    latestDate: snapshot.publication?.asOf ?? snapshot.latestDate ?? null,
    totalCount: snapshot.totalCount, currentPage: page, totalPages: snapshot.totalPages,
    basePath: company ? "/marketcaps" : `/${metric}`, publication: snapshot.publication,
    state: snapshot.state, revisionChanged: snapshot.revisionChanged, scopeKey, marketCsv,
    staticCsvSource: manifest?.scopes[scopeKey]?.csv ?? undefined };
  const data = rankingStructuredData({ ...ranking, documentScope,
    published: snapshot.state === "published" && !snapshot.revisionChanged && ranking.rows.length > 0
      && (!manifest || Boolean(ranking.staticCsvSource)) });
  const props = { ...ranking, structuredData: Object.entries(data).map(([key, node]) =>
    <script key={key} type="application/ld+json" dangerouslySetInnerHTML={jsonLd(node)} />) };
  return manifest ? <StaticRankingPage initial={{ ...props, rows: rows.map(prepareRankingTableRow) }}
    manifest={rankingManifestForPage(manifest, page)} documentScope={documentScope} />
    : <RankingPageView {...props} />;
}
