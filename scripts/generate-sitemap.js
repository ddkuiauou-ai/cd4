#!/usr/bin/env node

// Fallback for the manual Netlify job, which omits the App Router sitemap routes.
const fs = require("node:fs");
const path = require("node:path");
const { siteOrigin } = require("../config/site-origin.cjs");
const { canonicalPath } = require("./verify-static.cjs");

function findHtmlFiles(dir, baseDir = dir) {
  const pages = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      pages.push(...findHtmlFiles(file, baseDir));
    } else if (entry.isFile() && entry.name.endsWith(".html")) {
      const relative = path.relative(baseDir, file).replaceAll("\\", "/");
      const page = ("/" + relative).replace(/\/index\.html$/, "").replace(/\.html$/, "") || "/";
      if (/^\/(?:404|_not-found|(?:naver|google)[0-9a-f]+)$/i.test(page)) continue;
      const address = page === "/" ? "/" : page + "/";
      if (canonicalPath(address) === address) pages.push(address);
    }
  }
  return pages;
}

function generateSitemap(urls) {
  const entries = [...new Set(urls)].sort().map(url => {
    const location = new URL(url, siteOrigin).href.replaceAll("&", "&amp;");
    return `  <url><loc>${location}</loc></url>`;
  });
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...entries, "</urlset>", ""].join("\n");
}

function writeFallbackSitemap(output) {
  const file = path.join(output, "sitemap.xml");
  if (fs.existsSync(file) && /<sitemapindex[\s>]/.test(fs.readFileSync(file, "utf8"))) return false;
  const pages = findHtmlFiles(output);
  fs.writeFileSync(file, generateSitemap(pages));
  return true;
}

if (require.main === module && process.env.NEXT_OUTPUT_MODE?.toLowerCase() === "export") {
  console.log(writeFallbackSitemap(path.resolve(__dirname, "../out"))
    ? "Generated fallback sitemap.xml" : "Kept the App Router sitemap index");
}

module.exports = { findHtmlFiles, generateSitemap, writeFallbackSitemap };
