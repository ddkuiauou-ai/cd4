import { isStaticBuild, getStaticManifest } from '@/lib/static-build/server';
import { NextResponse } from "next/server";
import { rankingImage, siteConfig } from "@/config/site";
import type { MetricType } from "@/db/schema-postgres";
import { countCompanyMarketcaps } from "@/lib/data/company";
import { computeTotalPagesMixed } from "@/lib/data/pagination";
import { countSecurityRanks } from "@/lib/data/security";
import { getAllCompanyCodes, getAllSecurityCodes } from "@/lib/select";

const METRICS: MetricType[] = ["marketcap", "per", "pbr", "bps", "eps", "div", "dps"];

const CORE_STATIC_PATHS = ["/", "/dashboard"];

export const SITEMAP_CHUNK_SIZE = 5000;

const dedupe = (paths: string[]) => Array.from(new Set(paths));

async function getMetricPaths(): Promise<string[]> {
  const metricPageLists = await Promise.all(
    METRICS.map(async metric => {
      const basePath = `/${metric}`;
      const total = await countSecurityRanks(metric);
      const totalPages = computeTotalPagesMixed(total);

      const paths: string[] = [basePath];

      for (let page = 2; page <= totalPages; page += 1) {
        paths.push(`${basePath}/${page}`);
      }

      return paths;
    })
  );

  const companyTotal = await countCompanyMarketcaps();
  const companyPages = computeTotalPagesMixed(companyTotal);
  // Page one is already listed as "/" in CORE_STATIC_PATHS.
  const marketcapsPaths: string[] = [];

  for (let page = 2; page <= companyPages; page += 1) {
    marketcapsPaths.push(`/marketcaps/${page}`);
  }

  return metricPageLists.flat().concat(marketcapsPaths);
}

export async function getCorePaths(): Promise<string[]> {
  if (isStaticBuild()) return getStaticManifest().routes.map(row => row.path === "/" ? "/" : row.path.replace(/\/$/, "")).filter(value => !value.startsWith("/security/") && !value.startsWith("/company/")
    && value !== "/marketcaps"
    && !/^\/(?:marketcap|per|pbr|bps|eps|div|dps|marketcaps)\/1$/.test(value));
  return CORE_STATIC_PATHS.concat(await getMetricPaths());
}

export async function getSecurityPaths(): Promise<string[]> {
  const codes = await getAllSecurityCodes();
  const paths: string[] = [];

  for (const rawCode of dedupe(codes)) {
    const encodedCode = encodeURIComponent(rawCode);
    const basePath = `/security/${encodedCode}`;
    for (const segment of METRICS) {
      paths.push(`${basePath}/${segment}`);
    }
  }

  return paths;
}

export async function getCompanyPaths(): Promise<string[]> {
  const codes = await getAllCompanyCodes();
  const paths: string[] = [];

  for (const rawCode of dedupe(codes)) {
    const encodedCode = encodeURIComponent(rawCode);
    const basePath = `/company/${encodedCode}`;
    paths.push(basePath, `${basePath}/marketcap`);
  }

  return paths;
}

export function chunkPaths(paths: string[]): string[][] {
  if (paths.length === 0) {
    return [];
  }

  const chunks: string[][] = [];
  for (let i = 0; i < paths.length; i += SITEMAP_CHUNK_SIZE) {
    chunks.push(paths.slice(i, i + SITEMAP_CHUNK_SIZE));
  }
  return chunks;
}

export async function getSitemapChunks() {
  const [corePaths, securityPaths, companyPaths] = await Promise.all([
    getCorePaths(),
    getSecurityPaths(),
    getCompanyPaths(),
  ]);

  const chunks = new Map<string, string[]>();
  for (const [group, paths] of Object.entries({ core: corePaths, securities: securityPaths, companies: companyPaths })) {
    chunkPaths(paths).forEach((chunk, index) => chunks.set(`${group}-${index}`, chunk));
  }
  return chunks;
}

export function sitemapResponse(root: "sitemapindex" | "urlset", paths: string[]) {
  const tag = root === "sitemapindex" ? "sitemap" : "url";
  const imageNamespace = root === "urlset" && paths.includes("/")
    ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : "";
  // Neither request time nor build time tells us when a page last changed.
  const entries = paths.map(path => {
    const location = siteConfig.url + path + (tag === "url" && !path.endsWith("/") ? "/" : "");
    const image = imageNamespace && path === "/"
      ? `\n    <image:image><image:loc>${siteConfig.url}${rankingImage.src}</image:loc></image:image>` : "";
    return `  <${tag}>\n    <loc>${location.replaceAll("&", "&amp;")}</loc>${image}\n  </${tag}>`;
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${imageNamespace}>
${entries.join("\n")}
</${root}>`;
  return new NextResponse(xml, {
    headers: {
      "Content-Type": "application/xml",
      "Cache-Control": "public, max-age=0, s-maxage=3600",
    },
  });
}
