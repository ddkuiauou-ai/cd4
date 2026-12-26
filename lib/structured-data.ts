import { siteConfig } from "@/config/site";

const publisherId = `${siteConfig.url}/#organization`;

export function jsonLd(data: object) {
  return { __html: JSON.stringify(data).replace(/</g, "\\u003c") };
}

export function detailBreadcrumbs(rankPath: string, rankName: string, path: string, title: string) {
  // The company ranking and the home page have one canonical URL.
  const parents = rankPath === "/marketcaps"
    ? [{ path: "/", name: rankName }]
    : [{ path: "/", name: "홈" }, { path: `${rankPath}/`, name: rankName }];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [...parents, { path: `${path}/`, name: title }].map((entry, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: entry.name,
      item: `${siteConfig.url}${entry.path}`,
    })),
  };
}

export const siteStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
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
      logo: `${siteConfig.url}/icon.svg`,
    },
  ],
};
