const assert = require("node:assert/strict");
const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { findHtmlFiles, writeFallbackSitemap } = require("../scripts/generate-sitemap.js");
const { siteOrigin } = require("../config/site-origin.cjs");

test("static sitemap excludes both exported error layouts while preserving real pages", (t) => {
  const output = mkdtempSync(path.join(tmpdir(), "cd4-static-sitemap-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  for (const filename of [
    "index.html", "404.html", "404/index.html",
    "_not-found.html", "_not-found/index.html",
    "naver27f8d1c4892f79f1822ac4ed3baa4b4e.html", "googleabc123.html",
    "marketcaps/2/index.html", "company/KOSPI.005930/index.html",
    "marketcaps/index.html", "marketcaps/1/index.html", "per/1/index.html", "per/index.html",
    "security/KOSPI.005930/per/index.html", "articles/404/index.html",
    "asset.txt",
  ]) {
    const target = path.join(output, filename);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, "fixture");
  }

  const urls = findHtmlFiles(output).sort();
  assert.deepEqual(urls, [
    "/", "/articles/404/", "/company/KOSPI.005930/",
    "/marketcaps/2/", "/per/", "/security/KOSPI.005930/per/",
  ]);

  assert.equal(writeFallbackSitemap(output), true);
  const target = path.join(output, "sitemap.xml");
  const xml = readFileSync(target, "utf8");
  const locations = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.deepEqual(locations, urls.map((url) => siteOrigin + url));
  assert.doesNotMatch(xml, /<lastmod>/);
  const index = '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></sitemapindex>';
  writeFileSync(target, index);
  assert.equal(writeFallbackSitemap(output), false);
  assert.equal(readFileSync(target, "utf8"), index);
});
