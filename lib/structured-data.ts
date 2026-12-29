import { pageUrl, rankingImage, siteConfig } from "@/config/site";

const publisherId = `${siteConfig.url}/#organization`;

export function jsonLd(data: object) {
  return { __html: JSON.stringify(data).replace(/</g, "\\u003c") };
}

export function breadcrumbs(entries: { path: string; name: string }[]) {
  return {
    "@context": "https://schema.org",
    "@id": pageUrl(entries[entries.length - 1].path) + "#breadcrumb",
    "@type": "BreadcrumbList",
    itemListElement: entries.map((entry, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: entry.name,
      item: pageUrl(entry.path),
    })),
  };
}

export function detailBreadcrumbs(rankPath: string, rankName: string, path: string, title: string) {
  const parents = rankPath === "/"
    ? [{ path: "/", name: rankName }]
    : [{ path: "/", name: "홈" }, { path: rankPath, name: rankName }];
  return breadcrumbs([...parents, { path, name: title }]);
}

/** A browser-generated CSV has no stable file URL. Only advertise real HTTP downloads. */
export function dataset({ path, id, name, description, temporalCoverage, variableMeasured, download }: {
  path: string; id: string; name: string; description: string;
  temporalCoverage: string; variableMeasured: readonly string[]; download?: string;
}) {
  const url = pageUrl(path);
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    "@id": `${url}#${id}`,
    url, name, description, temporalCoverage, variableMeasured,
    inLanguage: "ko-KR",
    isAccessibleForFree: true,
    creator: { "@type": "Organization", "@id": publisherId, name: siteConfig.name, url: pageUrl("/") },
    ...(download && {
      distribution: {
        "@type": "DataDownload",
        encodingFormat: "text/csv",
        contentUrl: new URL(download, siteConfig.url).href,
      },
    }),
  };
}

export const siteStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${siteConfig.url}/#website`,
      name: siteConfig.name,
      alternateName: "천단",
      description: siteConfig.description,
      url: `${siteConfig.url}/`,
      inLanguage: "ko-KR",
      publisher: { "@id": publisherId },
    },
    {
      "@type": "Organization",
      "@id": publisherId,
      name: siteConfig.name,
      url: `${siteConfig.url}/`,
      logo: `${siteConfig.url}/android-chrome-512x512.png`,
    },
    {
      "@type": "WebPage",
      "@id": `${siteConfig.url}/#webpage`,
      url: pageUrl("/"),
      name: "기업 합산 시가총액 순위",
      inLanguage: "ko-KR",
      isPartOf: { "@id": `${siteConfig.url}/#website` },
      primaryImageOfPage: {
        "@type": "ImageObject",
        contentUrl: siteConfig.url + rankingImage.src,
        url: siteConfig.url + rankingImage.src,
        width: rankingImage.size,
        height: rankingImage.size,
        description: rankingImage.alt,
      },
    },
  ],
};
