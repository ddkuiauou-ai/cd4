const assert = require("node:assert/strict");
const test = require("node:test");
const { JSDOM } = require("jsdom");
const { createBusinessPageLoader } = require("./helpers/business-page-loader.cjs");
const { siteOrigin } = require("../config/site-origin.cjs");

const view = createBusinessPageLoader().load("lib/ranking-view.ts");
const pagination = createBusinessPageLoader().load("lib/data/pagination.ts");
const security = (rank, overrides = {}) => ({
  securityId: `s-${rank}`, companyId: `c-${rank}`, korName: `예시종목${rank}`,
  exchange: "KOSPI", ticker: String(rank).padStart(6, "0"), type: "보통주",
  currentRank: rank, priorRank: rank + 2, value: rank * 1e12, prices: [],
  ...overrides,
});
const company = (rank, overrides = {}) => ({
  companyId: `c-${rank}`, korName: `예시기업${rank}`,
  marketcap: rank * 1e12, marketcapRank: rank, marketcapPriorRank: rank + 2,
  marketcapDate: "2025-09-22T00:00:00.000Z",
  securities: [{ exchange: "KOSPI", ticker: String(rank).padStart(6, "0"), type: "보통주", prices: [] }],
  ...overrides,
});

test("company aggregate links and values stay distinct from the representative common stock", () => {
  const row = view.createRankingRows([company(1, { routeCode: "KOSPI.005930", marketcap: "549000000000000", securities: [{ securityId: "common-1", type: "보통주", exchange: "KOSPI", ticker: "005930", marketcap: "494300000000000", prices: [{ close: "83000", rate: "-4.51", date: "2025-09-23" }] }] })], "marketcap", "company")[0];
  assert.equal(row.value, "549000000000000");
  assert.equal(row.href, "/company/KOSPI.005930/marketcap");
  assert.equal(row.close, "83000");
  assert.equal(row.rate, -4.51);
  assert.equal(row.priceDate, "2025-09-23");
});

test("missing prices or representative security do not remove a ranked entity or fabricate links", () => {
  const rows = view.createRankingRows([company(1), company(2, { securities: [] })], "marketcap", "company");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].value, 1e12);
  assert.equal(rows[0].rate, null);
  assert.deepEqual(rows[0].prices, []);
  assert.equal(rows[1].href, "/company/c-2/marketcap");
  assert.equal(rows[1].value, 2e12);
});

test("every metric preserves null, zero, negative values, its detail URL, and raw security identity", () => {
  for (const metric of Object.keys(view.RANKING_METRICS)) {
    const rows = view.createRankingRows([security(1, { value: null, [metric]: 42, valueObservedAt: null, [`${metric}Date`]: "2026-10-06" }), security(2, { value: 0 }), security(3, { value: -12.3 })], metric, "security");
    assert.deepEqual(rows.map(row => row.value), [null, 0, -12.3]);
    assert.equal(rows[0].metricDate, null);
    assert.equal(rows[2].href, `/security/KOSPI.000003/${metric}`);
    assert.equal(rows[2].id, "s-3");
    assert.equal(view.formatRankingValue(metric, null), "—");
    assert.notEqual(view.formatRankingValue(metric, 0), "—");
    assert.match(view.formatRankingValue(metric, -12.3), /^-/);
  }
});

test("rank movement separates unchanged, unknown, improvement, decline, and large moves from prices", () => {
  assert.equal(view.rankMovement(2, 4), 2);
  assert.equal(view.rankMovement(3, 2), -1);
  assert.equal(view.rankMovement(1, 1), 0);
  assert.equal(view.rankMovement(1, null), null);
  assert.equal(view.rankMovement(0, 1), null);
  assert.equal(view.rankMovement(2, Infinity), null);
  assert.equal(view.rankMovement(103, 2_601), 2_498);
});

test("finite source decimals written in exponent form remain values rather than missing observations", () => {
  const row = view.createRankingRows([security(1, { value: "3.82158e-05", prices: [{ date: "2026-10-06", close: "1.23e5", rate: "2.5e-1" }] })], "per", "security")[0];
  assert.equal(row.value, "3.82158e-05"); assert.equal(row.close, "1.23e5"); assert.equal(row.rate, .25);
  assert.equal(view.formatRankingValue("per", row.value), "0.00배");
});

test("page boundaries expose all first twenty then the next hundred without overlap or an empty next link", () => {
  assert.deepEqual(pagination.computeMixedPagination(1), { page: 1, pageSize: 20, limit: 20, skip: 0 });
  assert.deepEqual(pagination.computeMixedPagination(2), { page: 2, pageSize: 100, limit: 100, skip: 20 });
  assert.deepEqual(pagination.computeMixedPagination(3), { page: 3, pageSize: 100, limit: 100, skip: 120 });
  assert.deepEqual(view.getRankingPager(1, 1), { prev: null, next: null });
  assert.deepEqual(view.getRankingPager(2, 2), { prev: 1, next: null });
  assert.deepEqual(view.getRankingPager(2, 3), { prev: 1, next: 3 });
  assert.equal(view.getRankingPager(4, 3), null);
  assert.equal(view.getRankingPager(1.5, 3), null);
});

test("detail neighbor selection independently handles first, middle, last, gaps, and missing ranks", () => {
  const items = [{ rank: null }, { rank: 4 }, { rank: 1 }, { rank: 2 }, { rank: 4 }, { rank: 0 }];
  const getRank = item => item.rank;
  assert.deepEqual(view.getRankNeighbors(items, 1, getRank), { prev: null, next: { rank: 2 } });
  assert.deepEqual(view.getRankNeighbors(items, 2, getRank), { prev: { rank: 1 }, next: { rank: 4 } });
  assert.deepEqual(view.getRankNeighbors(items, 4, getRank), { prev: { rank: 2 }, next: null });
  assert.deepEqual(view.getRankNeighbors(items, 3, getRank), { prev: { rank: 2 }, next: { rank: 4 } });
});

const publication = {
  asOf: "2026-10-06", revision: "9007199254740993", scopeKey: "krx-all",
  calculationId: "calc-ranking-1", publishedAt: "2026-10-06T08:00:00Z",
};
const publishedSecurity = (rank, overrides = {}) => ({
  securityId: `security-${rank}`, companyId: `company-${rank}`, korName: `공식종목${rank}`,
  exchange: "KOSPI", ticker: "005930", type: "보통주", currentRank: rank, priorRank: rank + 2,
  value: "9007199254740993", valueObservedAt: "2000-01-04", rankingState: "included", ...overrides,
});
const publishedCompany = (rank, overrides = {}) => ({
  companyId: `company-${rank}`, korName: `공식기업${rank}`, marketcap: "9007199254740993",
  marketcapRank: rank, marketcapPriorRank: rank + 2, marketcapDate: "2026-10-06",
  rankingState: "included", marketcapCompleteness: "complete", securities: [], ...overrides,
});

async function renderPage(route, {
  items = [], total = 120, page = 1, searchParams = {}, state = "published", revisionChanged = false,
  resultPublication = publication, marketCsv = null,
} = {}) {
  const calls = [];
  const result = { items, totalCount: total, totalPages: pagination.computeTotalPagesMixed(total),
    publication: resultPublication, state, revisionChanged };
  const loader = createBusinessPageLoader({
    "@/lib/data/market-csv": { getMarketCsvMetadata: async () => marketCsv },
    "@/lib/data/security": { getSecurityRanksPage: async (...args) => { calls.push(["security", ...args]); return result; } },
    "@/lib/data/company": { getCompanyRankingPage: async (...args) => { calls.push(["company", ...args]); return result; } },
  });
  return { ...await loader.renderRoute(route, { params: { page: String(page) }, searchParams }), calls };
}

function documentOf(html) { return new JSDOM(html).window.document; }
function rankingRows(document) { return [...document.querySelectorAll(".responsiveTable table tbody tr")]; }
function structuredData(document) {
  return [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap(script => {
    const value = JSON.parse(script.textContent);
    assert.equal(value["@context"], "https://schema.org");
    return value["@graph"] ?? value;
  });
}

test("home identifies the site and two distinct, visible downloads with their own dates and counts", async () => {
  const marketCsv = { date: "2026-10-08", rowCount: 2867, url: "/downloads/market/2026-10-08.csv" };
  const { html } = await renderPage("app/(market)/page.tsx", { items: [publishedCompany(1)], marketCsv });
  const document = documentOf(html);
  const data = structuredData(document);
  assert.deepEqual(data.map(node => node["@type"]), ["WebSite", "Organization", "WebPage", "Dataset", "Dataset"]);
  const [site, publisher, page, market, ranking] = data;
  assert.equal(site.url, siteOrigin + "/");
  assert.equal(site.publisher["@id"], publisher["@id"]);
  assert.equal(publisher.logo, siteOrigin + "/android-chrome-512x512.png");
  assert.equal(page.url, site.url);
  assert.equal(page.isPartOf["@id"], site["@id"]);
  const podium = document.querySelector(".companyBasis picture img");
  const image = page.primaryImageOfPage;
  assert.equal(image["@type"], "ImageObject");
  assert.equal(image.contentUrl, siteOrigin + "/stock-ranking-podium.webp");
  assert.equal(image.url, siteOrigin + podium.getAttribute("src"));
  assert.equal(image.description, podium.alt);
  assert.deepEqual([image.width, image.height, podium.width, podium.height], [1200, 1200, 1200, 1200]);
  assert.match(podium.parentNode.querySelector("source").srcset, /stock-ranking-podium-320.webp 320w/);
  assert.equal(podium.getAttribute("loading"), "lazy");
  assert.equal(document.querySelector(".marketGuide a[download]").getAttribute("href"), marketCsv.url);
  assert.match(document.querySelector(".marketGuide").textContent, /엑셀.*주가와 거래량.*지표 7개/);
  assert.equal(market.temporalCoverage, marketCsv.date);
  assert.equal(ranking.temporalCoverage, publication.asOf);
  assert.match(market.description, /2,867개.*거래량/);
  assert.match(ranking.description, /120개 기업.*기업 합산 시가총액/);
  assert.match(document.querySelector(".publication").textContent, /시가·고가·저가·종가.*거래량.*엑셀/);
  for (const [dataset, id] of [[market, "market-download"], [ranking, "ranking-download"]]) {
    assert.equal(dataset["@id"], site.url + "#" + id);
    assert.equal(dataset.url, site.url);
    assert.equal(dataset.creator["@id"], publisher["@id"]);
    assert.ok(dataset.description.length >= 50 && dataset.description.length <= 5000);
    assert.equal(dataset.distribution["@type"], "DataDownload");
    assert.equal(dataset.distribution.encodingFormat, "text/csv");
    const button = document.querySelector(id === "market-download" ? "#market-download" : "#ranking-download a[download]");
    assert.equal(dataset.distribution.contentUrl, siteOrigin + button.getAttribute("href"));
  }
});

test("only the published, nonempty first ranking page describes a complete dataset", async () => {
  for (const overrides of [{ total: 0 }, { state: "unpublished" }, { revisionChanged: true },
    { resultPublication: null }, { resultPublication: { ...publication, asOf: "2026-02-30" } }, { page: 2 }]) {
    const { html } = await renderPage("app/(market)/per/[page]/page.tsx", {
      items: overrides.total === 0 ? [] : [publishedSecurity(1)], ...overrides,
    });
    const data = structuredData(documentOf(html));
    assert.deepEqual(data.map(node => node["@type"]), overrides.page ? ["BreadcrumbList", "CollectionPage"] : ["BreadcrumbList"]);
    if (overrides.page) {
      assert.equal(data[1].url, siteOrigin + "/per/2/");
      assert.equal(data[1].mainEntity["@type"], "ItemList");
      assert.equal(data[1].mainEntity.itemListElement[0].item, undefined, "an old observation is not the current value");
    }
    assert.deepEqual(data[0].itemListElement.map(entry => entry.item), [
      siteOrigin + "/", siteOrigin + "/per/", ...(overrides.page ? [siteOrigin + "/per/2/"] : []),
    ]);
  }
});

test("an exported market scope points at the exact frozen ranking file without mixing revisions into page URLs", () => {
  const { rankingStructuredData } = createBusinessPageLoader().load("lib/ranking-structured-data.ts");
  const scopeKey = "kospi-common";
  const url = "/static-data/ranking/shared/ab/abcdef0123456789.csv";
  const { breadcrumbs, ranking } = rankingStructuredData({
    scope: "security", metric: "per", scopeKey, documentScope: scopeKey, basePath: "/per", currentPage: 1,
    totalCount: 170, publication: { ...publication, scopeKey }, staticCsvSource: { url }, published: true,
  });
  assert.equal(ranking.url, siteOrigin + "/per/kospi-common~1/");
  assert.equal(breadcrumbs.itemListElement.at(-1).item, ranking.url);
  assert.equal(ranking.distribution.contentUrl, siteOrigin + url);
  assert.match(ranking.name, /코스피 보통주.*PER/);
});

test("market context and export sit with the title before the ranking links, which retain the market without reusing a publication revision", async () => {
  const scopeKey = "kosdaq-preferred";
  const { html } = await renderPage("app/(market)/per/page.tsx", {
    items: [publishedSecurity(1)], searchParams: { scope: scopeKey, revision: publication.revision },
    resultPublication: { ...publication, scopeKey },
  });
  const document = documentOf(html);
  const context = document.querySelector(".tableToolbar");
  const basis = context.querySelector(".basis");
  const metrics = document.querySelector('nav[aria-label="전체 순위 지표"]');
  const csv = document.querySelector('a[href^="/ranking-data/"]');
  const [trail, dataset] = structuredData(document);
  assert.equal(dataset.url, siteOrigin + "/per/?scope=" + scopeKey);
  assert.equal(trail.itemListElement.at(-1).item, dataset.url);
  assert.equal(dataset.distribution.contentUrl, siteOrigin + csv.getAttribute("href"));
  assert.match(dataset.name, /코스닥 우선주.*PER/);
  assert.equal(document.querySelector(".ranking-main h1").textContent, "종목별 PER 순위");
  assert.equal(context.querySelector("nav"), null);
  assert.deepEqual([...basis.querySelectorAll("dt")].map(label => label.textContent), ["시장", "기준일"]);
  assert.match(basis.textContent, /시장코스닥 우선주.*기준일2026.10.06/);
  assert.equal(basis.querySelector("time").dateTime, publication.asOf);
  assert.equal(metrics.querySelectorAll("a").length, 8);
  assert.equal(metrics.querySelector('[aria-current="page"]').textContent, "PER");
  assert.equal(metrics.querySelector('a[title="기업 합산 시가총액"]').getAttribute("href"), "/");
  assert.equal(metrics.querySelector('a[title="종목별 시가총액"]').getAttribute("href"), `/marketcap?scope=${scopeKey}`);
  assert.equal(metrics.querySelector('a[title="주가순자산비율"]').getAttribute("href"), `/pbr?scope=${scopeKey}`);
  assert.equal(context.compareDocumentPosition(metrics) & 4, 4);
  assert.equal(basis.compareDocumentPosition(csv) & 4, 4);
  assert.equal(csv.compareDocumentPosition(document.querySelector(".responsiveTable")) & 4, 4);
  assert.ok(document.querySelector('a[href="/security/KOSPI.005930/per"]'));
});

test("both market-cap rankings have direct links alongside the six security metrics", async () => {
  for (const [route, items, scope] of [
    ["app/(market)/page.tsx", [publishedCompany(1)], "company"],
    ["app/(market)/marketcaps/page.tsx", [publishedCompany(1)], "company"],
    ["app/(market)/marketcap/page.tsx", [publishedSecurity(1)], "security"],
  ]) {
    const { html } = await renderPage(route, { items });
    const document = documentOf(html);
    const metrics = document.querySelector('nav[aria-label="전체 순위 지표"]');
    const active = metrics.querySelectorAll('[aria-current="page"]');
    const marketCapGroup = metrics.querySelector('[role="group"]');
    const marketCapLabel = document.getElementById(marketCapGroup.getAttribute("aria-labelledby"));
    assert.equal(marketCapLabel, marketCapGroup.firstElementChild);
    assert.equal(marketCapLabel.textContent, "시가총액");
    assert.deepEqual([...marketCapGroup.querySelectorAll("a")].map(link => link.textContent), ["기업 합산", "종목별"]);
    assert.equal(marketCapGroup.nextElementSibling.textContent, "PER");
    assert.deepEqual([...metrics.querySelectorAll("a")].map(link => [link.textContent, link.getAttribute("href")]), [
      ["기업 합산", "/"], ["종목별", "/marketcap"],
      ["PER", "/per"], ["PBR", "/pbr"], ["EPS", "/eps"], ["BPS", "/bps"],
      ["주당배당금", "/dps"], ["배당수익률", "/div"],
    ]);
    assert.equal(active.length, 1);
    assert.equal(active[0].textContent, scope === "company" ? "기업 합산" : "종목별");
    assert.equal(document.querySelector(".ranking-main h1").textContent,
      scope === "company" ? "기업 합산 시가총액 순위" : "종목별 시가총액 순위");
    assert.equal(document.querySelector('.ranking-main nav[aria-label="시가총액 조회 범위"]'), null);
    assert.match(document.querySelector(".tableToolbar .basis").textContent, /시장코스피 · 코스닥 전체/);
    assert.match(document.querySelector(".tableToolbar .basis").textContent, /기준일2026.10.06/);
    if (scope === "company") {
      assert.ok(document.querySelector('.responsiveTable a[href="/company/company-1/marketcap"]'));
      assert.match(document.querySelector(".dataBasis .companyBasis").textContent, /보통주·우선주 합산.*대표 보통주 기준/);
    }
  }
});

test("actual company routes render the twenty official entities with stable links and a revision-pinned export", async () => {
  const items = Array.from({ length: 20 }, (_, index) => publishedCompany(index + 1));
  for (const route of ["app/(market)/page.tsx", "app/(market)/marketcaps/page.tsx"]) {
    const { html, text, calls } = await renderPage(route, { items, total: 121 });
    const document = documentOf(html);
    assert.deepEqual(calls, [["company", 1, undefined]]);
    assert.equal(document.querySelectorAll(".ranking-main table").length, 1);
    assert.equal(rankingRows(document).length, 20);
    assert.deepEqual(rankingRows(document).map(row => row.querySelector("[data-rank]").dataset.rank), items.map(item => String(item.marketcapRank)));
    assert.match(text, /공식기업20/);
    const footer = document.querySelector(".listFooter");
    assert.equal(footer.previousElementSibling, document.querySelector(".responsiveTable"));
    assert.equal(footer.querySelector(".listRange strong").textContent, "1–20위");
    assert.equal(footer.querySelector(".listRange span").textContent, "전체 121개 기업");
    assert.equal(footer.querySelector('.pageIndicator [aria-hidden="true"]').textContent, "1 / 3 페이지");
    assert.ok(document.querySelector('a[href="/company/company-20/marketcap"]'));
    assert.equal(document.querySelector('a[href^="/marketcaps/2"]').getAttribute("href"), `/marketcaps/2?revision=${publication.revision}`);
    assert.equal(document.querySelector('a[href^="/ranking-data/"]').getAttribute("href"), `/ranking-data/companies-marketcap.csv?revision=${publication.revision}&scope=krx-all`);
    assert.equal(document.querySelector("td.metricCell .value").textContent, "9,007.2조");
  }
});

test("all seven actual metric pages show their approved labels while retaining tem ranks, identity and export links", async () => {
  const items = Array.from({ length: 20 }, (_, index) => publishedSecurity(index + 1));
  const columns = { marketcap: "시가총액", per: "주가수익비율(PER)", pbr: "주가순자산비율(PBR)",
    eps: "주당순이익(EPS)", bps: "주당순자산(BPS)", dps: "주당배당금", div: "배당수익률" };
  const units = { marketcap: "조", per: "배", pbr: "배", eps: "원", bps: "원", dps: "원", div: "%" };
  for (const metric of Object.keys(view.RANKING_METRICS)) {
    const { html, calls } = await renderPage(`app/(market)/${metric}/page.tsx`, { items });
    const document = documentOf(html);
    assert.deepEqual(calls, [["security", metric, 1, "asc", "krx-all", undefined]]);
    assert.equal(document.querySelectorAll(".ranking-main table").length, 1);
    assert.equal(rankingRows(document).length, 20);
    assert.deepEqual(rankingRows(document).map(row => row.querySelector("[data-rank]").dataset.rank), items.map(item => String(item.currentRank)));
    assert.ok(document.querySelector(`a[href="/security/KOSPI.005930/${metric}"]`));
    const exportURL = new URL(document.querySelector('a[href^="/ranking-data/"]').getAttribute("href"), "https://example.test");
    assert.equal(exportURL.pathname, `/ranking-data/securities-${metric}.csv`);
    assert.equal(exportURL.searchParams.get("revision"), publication.revision);
    assert.equal(exportURL.searchParams.get("scope"), "krx-all");
    assert.equal(document.querySelector(".tableToolbar time").dateTime, publication.asOf);
    assert.equal(document.querySelector("th.metricCell").textContent, columns[metric]);
    assert.equal(document.querySelector(".valueUnit").textContent, units[metric]);
    assert.equal(document.querySelector(".sortHint")?.textContent, ["per", "pbr"].includes(metric) ? "낮은 배수부터" : undefined);
    assert.equal(document.querySelector("td.metricCell .value").textContent, view.formatRankingValue(metric, items[0].value));
    assert.match(document.querySelector(".quoteHeading").textContent, /종가전일 등락률추이/);
    assert.doesNotMatch(document.querySelector("tbody").textContent, /2000-01-04/);
  }
});

test("one server-rendered table associates each entity's four cells with accessible column headers", async () => {
  const { html } = await renderPage("app/(market)/page.tsx", {
    items: [publishedCompany(1, { securities: [{ securityId: "common-1", type: "보통주", exchange: "KOSPI", ticker: "005930", prices: [
      { date: "2026-10-05", close: "9007199254740992" },
      { date: "2026-10-06", close: "9007199254740993", rate: "-1.23" },
    ] }] })], total: 1,
  });
  const document = documentOf(html);
  const tables = document.querySelectorAll(".ranking-main table");
  assert.equal(tables.length, 1, "Viewport changes must reuse one server-rendered set of rows");
  const table = tables[0];
  assert.equal(table.getAttribute("role"), "table");
  assert.match(table.querySelector("caption").textContent, /기업 합산.*순위.*주가 등락과 별개/);
  const headers = [...table.querySelectorAll('thead th[scope="col"]')];
  assert.equal(headers.length, 4);
  assert.equal(new Set(headers.map(header => header.id)).size, 4);
  headers.forEach(header => {
    assert.ok(header.id);
    assert.equal(header.getAttribute("role"), "columnheader");
  });
  const rows = rankingRows(document);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].getAttribute("role"), "row");
  const cells = [...rows[0].querySelectorAll(":scope > td")];
  assert.equal(cells.length, 4);
  cells.forEach((cell, index) => {
    assert.equal(cell.getAttribute("role"), "cell");
    assert.ok(cell.getAttribute("headers")?.split(/\s+/).includes(headers[index].id));
  });
  assert.equal(table.querySelectorAll(".position").length, 1);
  assert.equal(table.querySelectorAll(".nameLink").length, 1);
  assert.equal(table.querySelector("button, summary, [role='button']"), null);
  assert.ok(cells[1].querySelector('a[href="/company/company-1/marketcap"]'));
  assert.equal(cells[2].querySelector(".value").textContent, "9,007.2조");
  assert.equal(table.querySelector(".quoteHeading strong").textContent, "대표 보통주 주가");
  assert.match(cells[3].textContent, /9,007,199,254,740,993원/);
  assert.match(cells[3].textContent, /-1\.23%/);
  assert.match(cells[3].querySelector('[role="img"]').getAttribute("aria-label"), /공식기업1 주가 추이/);
  assert.ok(cells[3].querySelector("svg polyline"), "Price history must exist before browser measurements run");
});

test("server-rendered responsive quotes preserve gaps, a zero price, and latest missing-price states", async () => {
  const { html } = await renderPage("app/(market)/marketcap/page.tsx", {
    items: [
      publishedSecurity(1, { prices: [
        { date: "2026-10-04", close: "100" },
        { date: "2026-10-05", close: null },
        { date: "2026-10-06", close: "200", rate: "2" },
      ] }),
      publishedSecurity(2, { prices: [{ date: "2026-10-06", close: "0", rate: "0" }] }),
      publishedSecurity(3, { prices: [
        { date: "2026-10-05", close: "100" },
        { date: "2026-10-06", close: null, rate: null },
      ] }),
      publishedSecurity(4, { prices: [] }),
    ], total: 4,
  });
  const quotes = rankingRows(documentOf(html)).map(row => row.cells[3]);
  assert.equal(quotes.length, 4);
  assert.equal(quotes[0].querySelectorAll("polyline").length, 2, "Missing observations must not be bridged");
  assert.ok(quotes[0].querySelector(".sparklineEndpoint"));
  assert.match(quotes[1].textContent, /0원/);
  assert.ok(quotes[1].querySelector(".sparklineEndpoint"), "A valid zero observation must retain its endpoint");
  assert.equal(quotes[2].querySelectorAll("polyline").length, 1);
  assert.equal(quotes[2].querySelector(".sparklineEndpoint"), null, "An older valid point must not stand in for a missing latest endpoint");
  assert.match(quotes[2].textContent, /가격 정보 없음/);
  assert.equal(quotes[3].querySelector("svg"), null);
  assert.match(quotes[3].textContent, /가격 정보 없음/);
});

test("official ranking values preserve supplied zero and negatives and are not filtered by current master status", async () => {
  const { html } = await renderPage("app/(market)/per/page.tsx", { items: [
    publishedSecurity(1, { value: "0", type: "우선주", delistedAt: "2020-01-01" }),
    publishedSecurity(6, { value: "-12.30", priorRank: 4, delistedAt: "2025-01-01" }),
    publishedSecurity(9, { value: "9007199254740993.125", priorRank: null }),
  ], total: 3 });
  const document = documentOf(html);
  const rows = rankingRows(document);
  assert.deepEqual(rows.map(row => row.querySelector("[data-rank]").dataset.rank), ["1", "6", "9"]);
  assert.deepEqual(rows.map(row => row.querySelector(".value").textContent), [
    "0.00배", "-12.30배", "9,007,199,254,740,993.13배",
  ]);
  assert.match(rows[0].textContent, /우선주/);
  assert.match(rows[1].querySelector(".position .sr-only").textContent, /2계단 하락/);
  assert.match(rows[2].querySelector(".position .sr-only").textContent, /이전 순위 정보가 없습니다/);
  assert.equal(rows.length, 3);
});

test("metric page two renders the hundred-item next window and carries both revision and scope", async () => {
  const scope = "kosdaq-preferred";
  const resultPublication = { ...publication, scopeKey: scope };
  const items = Array.from({ length: 100 }, (_, index) => publishedSecurity(index + 21));
  for (const metric of Object.keys(view.RANKING_METRICS)) {
    const { html, text, calls } = await renderPage(`app/(market)/${metric}/[page]/page.tsx`, {
      items, page: 2, searchParams: { scope, revision: publication.revision }, resultPublication,
    });
    const document = documentOf(html);
    assert.deepEqual(calls, [["security", metric, 2, "asc", scope, publication.revision]]);
    assert.equal(document.querySelectorAll(".ranking-main table").length, 1);
    assert.equal(rankingRows(document).length, 100);
    assert.match(text, /공식종목21/);
    assert.match(text, /공식종목120/);
    assert.equal(document.querySelector(".listRange strong").textContent, "21–120위");
    assert.equal(document.querySelector(".listRange span").textContent, "전체 120개 종목");
    const pager = document.querySelector('nav[aria-label="순위 목록 페이지"]');
    assert.equal(pager.querySelector("a").getAttribute("href"), `/${metric}?revision=${publication.revision}&scope=${scope}`);
    assert.equal(pager.querySelectorAll('a[rel="prev"], a[rel="next"]').length, 1);
  assert.deepEqual([...pager.querySelectorAll("details a")].map(link => link.textContent), ["1–20", "21–120"]);
  }
});

test("company page two renders one hundred official totals with a first-page previous link", async () => {
  const { html, calls } = await renderPage("app/(market)/marketcaps/[page]/page.tsx", {
    items: Array.from({ length: 100 }, (_, index) => publishedCompany(index + 21)), page: 2,
    searchParams: { revision: publication.revision },
  });
  const document = documentOf(html);
  assert.deepEqual(calls, [["company", 2, publication.revision]]);
  assert.equal(document.querySelectorAll(".ranking-main table").length, 1);
  assert.equal(rankingRows(document).length, 100);
  const pager = document.querySelector('nav[aria-label="순위 목록 페이지"]');
  assert.equal(pager.querySelector("a").getAttribute("href"), `/?revision=${publication.revision}`);
  assert.equal(pager.querySelectorAll('a[rel="prev"], a[rel="next"]').length, 1);
  assert.deepEqual([...pager.querySelectorAll("details a")].map(link => link.textContent), ["1–20", "21–120"]);
});

test("published zero-member rankings allow a header-only export while unpublished rankings have no export", async () => {
  const completed = await renderPage("app/(market)/per/page.tsx", { total: 0 });
  assert.match(completed.text, /공개된 순위 대상은 0개/);
  assert.match(completed.text, /자료 갱신 번호 9007199254740993/);
  assert.match(completed.html, /securities-per\.csv\?revision=9007199254740993/);
  assert.doesNotMatch(completed.html, /다음 페이지|<tbody\b/);
  const unpublished = await renderPage("app/(market)/per/page.tsx", { total: 0, state: "unpublished", resultPublication: null });
  assert.match(unpublished.text, /아직 공개된 순위가 없습니다/);
  assert.doesNotMatch(unpublished.text, /완료됐으며.*0건/);
  assert.doesNotMatch(unpublished.html, /ranking-data\/|다음 페이지|<tbody\b/);
});

test("a replaced revision refreshes from the same scope and does not display new rows under an old URL", async () => {
  const { html, text, calls } = await renderPage("app/(market)/per/[page]/page.tsx", {
    total: 1, page: 2, revisionChanged: true,
    searchParams: { revision: "1", scope: "kospi" }, resultPublication: { ...publication, scopeKey: "kospi" },
  });
  assert.deepEqual(calls, [["security", "per", 2, "asc", "kospi", "1"]]);
  assert.match(text, /자료가 갱신되었습니다/);
  assert.match(html, /href="\/per\?scope=kospi"[^>]*>최신 자료 보기/);
  assert.doesNotMatch(html, /<tbody\b|ranking-data\/|다음 페이지/);
});

test("invalid page numbers and nonexistent current pages produce 404 rather than an empty result", async () => {
  for (const page of ["2x", 0, -1, 1.5, "Infinity", "9007199254740993"]) {
    await assert.rejects(renderPage("app/(market)/per/[page]/page.tsx", { page, total: 200 }), /NOT_FOUND/);
  }
  await assert.rejects(renderPage("app/(market)/per/[page]/page.tsx", { page: 2, total: 20 }), /NOT_FOUND/);
  await assert.rejects(renderPage("app/(market)/marketcaps/[page]/page.tsx", { page: 3, total: 120 }), /NOT_FOUND/);
});

test("ambiguous aliases use immutable IDs, prices stay exact, and dated chart gaps are preserved", async () => {
  const rows = view.createRankingRows([publishedSecurity(1, { routeCode: null, prices: [
    { date: "2026-10-06", close: "9007199254740993", rate: "-1.23", volume: "9007199254740993" },
    { date: "2026-10-02", close: "100", rate: "2", volume: "0" },
    { date: "2026-10-03", close: null, rate: null, volume: null },
  ] })], "marketcap", "security");
  assert.equal(rows[0].href, "/security/security-1/marketcap");
  assert.equal(rows[0].close, "9007199254740993");
  assert.equal(rows[0].volume, "9007199254740993");
  assert.equal(rows[0].rate, -1.23);
  assert.equal(rows[0].prices.at(-1).close, "9007199254740993");
  assert.deepEqual(rows[0].prices.map(price => price.date), ["2026-10-02", "2026-10-03", "2026-10-06"]);
  const loader = createBusinessPageLoader();
  const React = require("react");
  const { RankingQuote } = loader.load("components/ranking-quote.tsx");
  const quote = documentOf((await loader.renderElement(React.createElement(RankingQuote, { row: rows[0] }))).html);
  assert.equal(quote.querySelector(".price").textContent, "9,007,199,254,740,993원");
  assert.equal(quote.querySelector(".price[title], .rate[title]"), null);
  assert.equal(quote.querySelector(".rate").textContent, "-1.23%");
  assert.equal(quote.querySelectorAll("polyline").length, 2);
  assert.equal(quote.querySelectorAll("circle").length, 2);
  assert.match(quote.querySelector('[role="img"]').getAttribute("aria-label"), /주가 추이$/);
  const adjacent = view.createRankingRows([publishedSecurity(2, { prices: [
    { date: "2026-10-02", close: "9007199254740992" }, { date: "2026-10-03", close: "9007199254740993" },
  ] })], "marketcap", "security")[0];
  const exactChart = documentOf((await loader.renderElement(React.createElement(RankingQuote, { row: adjacent }))).html);
  const [, , width, height] = exactChart.querySelector("svg").getAttribute("viewBox").split(" ").map(Number);
  const points = exactChart.querySelector("polyline").getAttribute("points").split(" ").map(pair => pair.split(",").map(Number));
  assert.deepEqual(points, [[0, height], [width, 0]], "A one-won change above the safe integer range must span the plot without flattening");
});

test("sparkline and quote directions follow the stored daily rate independently of the whole price trend", async () => {
  const loader = createBusinessPageLoader();
  const React = require("react");
  const { RankingQuote } = loader.load("components/ranking-quote.tsx");
  for (const [rate, direction, prices] of [
    [2, "up", ["200", "100"]], [-2, "down", ["100", "200"]],
    [0, "flat", ["100", "200"]], [null, "flat", ["200", "100"]],
  ]) {
    const row = view.createRankingRows([publishedSecurity(1, { prices: [
      { date: "2026-10-05", close: prices[0] }, { date: "2026-10-06", close: prices[1], rate },
    ] })], "marketcap", "security")[0];
    const document = documentOf((await loader.renderElement(React.createElement(RankingQuote, { row }))).html);
    assert.equal(document.querySelector(".sparkline").dataset.direction, direction);
    assert.equal(document.querySelector(".rate").dataset.direction, direction);
    assert.equal(document.querySelector(".rate").textContent, view.formatRankingRate(rate));
  }
});

test("the latest endpoint follows the last plotted price through gaps, exact large values and a single zero observation", async () => {
  const loader = createBusinessPageLoader();
  const React = require("react");
  const { RankingQuote } = loader.load("components/ranking-quote.tsx");
  const date = index => `2026-10-${String(index + 1).padStart(2, "0")}`;
  for (const { values, endpoint, segments, isolated } of [
    { values: ["9007199254740992", "9007199254740993"], endpoint: [1, 0], segments: 1, isolated: 0 },
    { values: ["100", null, "200"], endpoint: [1, 0], segments: 2, isolated: 2 },
    { values: ["0"], endpoint: [.5, .5], segments: 1, isolated: 1 },
    { values: ["100", null], endpoint: null, segments: 1, isolated: 1 },
    { values: ["100", "not-a-price"], endpoint: null, segments: 1, isolated: 1 },
    { values: [null], endpoint: null, segments: 0, isolated: 0 },
  ]) {
    const row = view.createRankingRows([publishedSecurity(1, { prices: values.map((close, index) => ({ date: date(index), close })) })], "marketcap", "security")[0];
    const document = documentOf((await loader.renderElement(React.createElement(RankingQuote, { row }))).html);
    assert.equal(document.querySelectorAll("polyline").length, segments);
    assert.equal(document.querySelectorAll("circle").length, isolated);
    const marker = document.querySelector(".sparklineEndpoint");
    if (!endpoint) {
      assert.equal(marker, null);
      assert.equal(document.querySelector(".price").textContent, "가격 정보 없음");
      if (!segments) {
        assert.equal(document.querySelector("svg"), null);
        assert.equal(document.querySelector('[role="img"]').getAttribute("aria-label"), "가격 추이 정보 없음");
      }
    }
    else {
      assert.ok(marker);
      assert.equal(marker.getAttribute("aria-hidden"), "true");
      assert.equal(marker.closest("svg"), null, "The endpoint must keep its circular shape outside a stretched SVG");
      const svg = document.querySelector("svg");
      const [, , width, height] = svg.getAttribute("viewBox").split(" ").map(Number);
      const finalPoint = [...svg.querySelectorAll("polyline")].at(-1).getAttribute("points").split(" ").at(-1).split(",").map(Number);
      assert.equal(svg.parentElement, marker.parentElement, "The line and marker must share the same inset");
      const expectedPoint = [endpoint[0] * width, endpoint[1] * height];
      assert.deepEqual(finalPoint, expectedPoint);
      assert.equal(svg.getAttribute("preserveAspectRatio"), "none");
      assert.equal(svg.getAttribute("aria-hidden"), "true");
      assert.ok(Math.abs(parseFloat(marker.style.left) - finalPoint[0] / width * 100) < 0.001);
      assert.ok(Math.abs(parseFloat(marker.style.top) - finalPoint[1] / height * 100) < 0.001);
      if (values.length === 1) assert.equal(document.querySelector(".price").textContent, "0원");
    }
  }
});

test("ranking movement exposes its own direction and preserves unchanged and unavailable states", async () => {
  const loader = createBusinessPageLoader();
  const React = require("react");
  const { RankingTablePosition } = loader.load("components/ranking-row-parts.tsx");
  for (const [rank, priorRank, direction, label] of [
    [3, 10, "up", "7계단 상승"], [10, 3, "down", "7계단 하락"], [3, 3, "flat", "순위 유지"],
    [3, null, null, "이전 순위 정보가 없습니다"], [null, 3, null, "순위 정보 없음"],
  ]) {
    const document = documentOf((await loader.renderElement(React.createElement(RankingTablePosition, { rank, priorRank }))).html);
    const movement = document.querySelector(".movement");
    assert.ok(document.querySelector(".position .sr-only").textContent.includes(label));
    assert.equal(document.querySelector("button, [role='tooltip']"), null);
    if (!direction) assert.equal(movement, null);
    else {
      assert.equal(movement.dataset.direction, direction);
      assert.equal(movement.textContent, direction === "flat" ? "유지" : "7");
    }
  }
});

test("responsive ranking rows keep price and rank directions independent", async () => {
  const scenarios = [
    { rank: 1, priorRank: 3, rate: -2, priceDirection: "down", rankDirection: "up" },
    { rank: 4, priorRank: 2, rate: 2, priceDirection: "up", rankDirection: "down" },
    { rank: 5, priorRank: 5, rate: 0, priceDirection: "flat", rankDirection: "flat" },
    { rank: 6, priorRank: null, rate: null, priceDirection: "flat", rankDirection: null },
  ];
  const { html } = await renderPage("app/(market)/marketcap/page.tsx", { total: 4,
    items: scenarios.map(({ rank, priorRank, rate }) => publishedSecurity(rank, { priorRank, prices: [
      { date: "2026-10-05", close: "100" }, { date: "2026-10-06", close: "200", rate },
    ] })),
  });
  const document = documentOf(html);
  const entries = rankingRows(document);
  assert.equal(entries.length, scenarios.length);
  entries.forEach((entry, index) => {
    const scenario = scenarios[index];
    assert.equal(entry.querySelector(".rate").dataset.direction, scenario.priceDirection);
    assert.equal(entry.querySelector(".sparkline").dataset.direction, scenario.priceDirection);
    assert.equal(entry.querySelector(".sparklineEndpoint").getAttribute("aria-hidden"), "true");
    const movement = entry.querySelector(".movement");
    assert.equal(movement?.dataset.direction ?? null, scenario.rankDirection);
  });
});

test("partial and missing company inputs remain ranked with only the publication date in the heading", async () => {
  const common = date => ({ securityId: `common-${date}`, exchange: "KOSPI", ticker: "005930", type: "보통주",
    prices: [{ date, close: "83000", rate: "2", volume: "1200" }] });
  const { html, text } = await renderPage("app/(market)/marketcaps/page.tsx", { items: [
    publishedCompany(1, { value: null, marketcap: null, securities: [common("2026-10-02")], marketcapCompleteness: "missing_input" }),
    publishedCompany(2, { securities: [common("2026-10-06")], marketcapCompleteness: "insufficient_link" }),
    publishedCompany(3),
  ], total: 3, resultPublication: { ...publication, asOf: "2026-10-08" } });
  const document = documentOf(html);
  assert.equal(rankingRows(document).length, 3);
  assert.match(text, /합산 자료 부족/);
  assert.match(text, /합산 자료 연결 근거 부족/);
  const basis = document.querySelector(".tableToolbar .basis");
  assert.deepEqual([...basis.querySelectorAll("dt")].map(label => label.textContent), ["시장", "기준일"]);
  assert.match(basis.textContent, /기준일2026.10.08/);
  assert.doesNotMatch(text, /2026\.10\.02|2026\.10\.06|가격 관측일/);
  assert.doesNotMatch(document.querySelector(".dataBasis").textContent, /기준일/);
  assert.match(rankingRows(document)[2].textContent, /대표 종목 없음/);
  assert.ok(rankingRows(document)[2].querySelector('a[href="/company/company-3/marketcap"]'));
  assert.match(rankingRows(document)[0].querySelector(".value").textContent, /지표 정보 없음/);
});
