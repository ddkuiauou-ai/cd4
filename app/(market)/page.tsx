import { readPageSearch } from '@/lib/static-page-search';
import { PublishedRankingPage } from '@/components/published-ranking-page';
import type { RankingSearch } from '@/lib/ranking-view';
import { rankingMetadata } from '@/lib/business-metadata';
import { jsonLd, siteStructuredData } from '@/lib/structured-data';

export async function generateMetadata({ searchParams }: { searchParams: Promise<RankingSearch> }) {
  return rankingMetadata(null, '/', await readPageSearch(searchParams));
}

export default async function Page({ searchParams }: { searchParams: Promise<RankingSearch> }) {
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(siteStructuredData)} />
    <PublishedRankingPage company search={await readPageSearch(searchParams)} />
  </>;
}
