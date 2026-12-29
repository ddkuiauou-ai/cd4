const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const { JSDOM } = require("jsdom");
const { createBusinessPageLoader } = require("./helpers/business-page-loader.cjs");

const { siteOrigin: origin } = require("../config/site-origin.cjs");
const security = { securityId: "stable-security", companyId: "stable-company", ticker: "005930", korName: "삼성전자", name: "Samsung", exchange: "KOSPI", type: "보통주" };
const company = { companyId: "stable-company", name: "Samsung", korName: "삼성전자 회사" };

const day = "2026-10-16";
const publication = { scopeKey: "krx-all", asOf: day, revision: "9", calculationId: "public-calc" };
const routeCode = "KOSPI.005930";
const amount = "9007199254740993123";

function sampleSecurity(metric, missing = false) {
  const value = metric === "marketcap" ? amount : "32.63";
  return {
    security: { ...security, state: "published", publication, routeCode,
      [metric]: missing ? null : value, [metric + "Date"]: day, [metric + "State"]: missing ? "source_missing" : "provided",
      price: "210000", priceDate: day, priceState: "provided" },
    ranking: missing ? null : { state: "published", publication, rankDate: day, currentRank: 12,
      rankingState: "included", valueObservedAt: day, value },
    history: [{ date: day, [metric]: missing ? null : value, [metric + "State"]: missing ? "source_missing" : "provided" }],
    priceHistory: [{ date: day, close: "210000" }], neighbors: [], companySecs: [], company: null,
  };
}

function sampleCompany() {
  return {
    company: { ...company, companyKorName: company.korName, routeCode, state: "published", publication,
      totalMarketcapDate: day, totalMarketcap: amount, marketcapRank: 1, rankingState: "included",
      marketcapCompleteness: "complete", compositionComplete: true, securities: [security] },
    history: [{ date: day, totalMarketcap: amount }], priceHistory: [], neighbors: [], companySecs: [], security: null,
  };
}

// Stub only the public snapshot boundary. The route, financial rules, serialization
// and canonical URL builders are shared with the actual pages.
function metadataFixture({ ambiguous = false, absent = false, missingHistory = false } = {}) {
  const calls = [];
  const published = (scopeKey, revision, kind) => {
    const changed = revision != null && revision !== publication.revision;
    return { state: "published", revisionChanged: changed, publication: { ...publication, scopeKey },
      totalCount: 1350, totalPages: 15, items: changed ? [] : kind === "company"
        ? [{ ...company, routeCode, marketcap: amount, marketcapDate: day, marketcapRank: 1, marketcapCompleteness: "complete" }]
        : [{ ...security, routeCode, value: "32.63", currentRank: 12, valueObservedAt: day }] };
  };
  const loader = createBusinessPageLoader({
    "@/lib/data/detail-snapshot": {
      getSecurityDetailSnapshot: async (...args) => {
        calls.push(["stock", ...args]);
        return absent || ambiguous ? null : sampleSecurity(args[1], missingHistory);
      },
      getCompanyDetailSnapshot: async code => {
        calls.push(["company", code]);
        return absent ? null : sampleCompany();
      },
    },
    "@/lib/data/security": { getSecurityRanksPage: async (metric, page, order, scopeKey, revision) => {
      calls.push(["ranking", metric, page, scopeKey, revision]);
      return published(scopeKey, revision, "security");
    } },
    "@/lib/data/company": { getCompanyRankingPage: async (page, revision) => {
      calls.push(["company-ranking", page, revision]);
      return published("krx-all", revision, "company");
    } },
    "@/lib/data/market-csv": { getMarketCsvMetadata: async () => ({ date: day, rowCount: 2167 }) },
    "./entity-route-inventory": { getEntityRouteInventory: () => assert.fail("duplicated identity inventory") },
  });
  return { calls, load: loader.load };
}

function pageProps(code, search = {}) {
  return { params: Promise.resolve({ secCode: code }), searchParams: Promise.resolve(search) };
}

function assertGraph(metadata, canonical) {
  assert.equal(metadata.alternates.canonical, canonical);
  assert.equal(metadata.openGraph.url, canonical);
  for (const social of [metadata.openGraph, metadata.twitter]) {
    assert.equal(social.title, metadata.title);
    assert.equal(social.description, metadata.description);
  }
  assert.equal(metadata.openGraph.siteName, "천하제일 단타대회");
  assert.equal(metadata.openGraph.locale, "ko_KR");
  const [image] = metadata.openGraph.images;
  assert.equal(image.url, `${origin}/opengraph-image.png`);
  assert.deepEqual([image.width, image.height, image.type], [1200, 630, "image/png"]);
  assert.match(image.alt, /천하제일 단타대회.*황소.*곰/);
  assert.deepEqual(metadata.twitter.images, [image]);
  assert.doesNotMatch(JSON.stringify(metadata), /실시간/);
}

// Extract the metadata declaration without initializing the layout's font and providers.
function rootMetadata() {
  const filename = path.resolve(__dirname, "../app/layout.tsx");
  const source = ts.createSourceFile(filename, readFileSync(filename, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declaration = source.statements.find(statement => ts.isVariableStatement(statement)
    && statement.declarationList.declarations.some(value => value.name.getText(source) === "metadata"));
  const mod = new Module(filename);
  mod.require = name => {
    assert.equal(name, "site-config");
    return { siteConfig: createBusinessPageLoader().load("config/site.ts").siteConfig };
  };
  mod._compile(ts.transpileModule(`const { siteConfig } = require("site-config");\n${declaration.getText(source)}`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
  return mod.exports.metadata;
}

test("all actual security routes identify the security and retain their unique legacy canonical and branded OG", async () => {
  const labels = { marketcap: "시가총액", per: "주가수익비율", pbr: "주가순자산비율", eps: "주당순이익",
    bps: "주당순자산", div: "배당수익률", dps: "주당배당금" };
  const { load, calls } = metadataFixture();
  for (const metric of ["marketcap", "per", "pbr", "eps", "bps", "div", "dps"]) {
    calls.length = 0;
    const page = load(`app/security/[secCode]/${metric}/page.tsx`);
    const metadata = await page.generateMetadata(pageProps("stable-security", { start: "2020-01-01", end: "2026-10-02" }));
    assertGraph(metadata, `${origin}/security/KOSPI.005930/${metric}/`);
    assert.match(metadata.title, /삼성전자\(005930\)/);
    assert.ok(metadata.description.includes(labels[metric]));
    assert.match(metadata.description, /KOSPI 005930/);
    assert.match(metadata.description, /CSV/);
    assert.doesNotMatch(metadata.description, /XLSX|실시간|오늘/);
    if (metric === "marketcap") {
      assert.match(metadata.title, /주가.*시가총액.*거래량/);
      assert.match(metadata.description, /수정주가·거래량 CSV.*시가총액 이력.*엑셀/);
    }
    assert.deepEqual(calls, [["stock", "stable-security", metric]]);
    assert.ok(metadata.description.startsWith(day));
    assert.match(metadata.description, /12위/);
    if (metric === "per") assert.match(metadata.description, /PER 32\.63배.*전체 이력.*수정종가.*CSV/);
    assert.doesNotMatch(metadata.description, /2020-01-01|2026-10-02/, "selected source windows cannot pretend to be an official metadata date");
  }
});

test("one company and one security keep separate stable IDs across their existing detail pages and rank observations", async () => {
  const { load } = metadataFixture();
  const { companySearchAnswer, securitySearchAnswer } = load("lib/detail-search.ts");
  const { detailWebPage } = load("lib/detail-structured-data.ts");
  const { rankingPage, rankingStructuredData } = load("lib/ranking-structured-data.ts");
  const companyAnswer = companySearchAnswer(sampleCompany());
  const stockAnswer = securitySearchAnswer(sampleSecurity("per"), "per");
  assert.notEqual(companyAnswer.subjectId, stockAnswer.subjectId);
  assert.equal(stockAnswer.subjectId, securitySearchAnswer(sampleSecurity("marketcap"), "marketcap").subjectId);
  for (const isCompany of [true, false]) {
    const metric = isCompany ? "marketcap" : "per";
    const basePath = isCompany ? "/marketcaps" : "/per";
    const answer = isCompany ? companyAnswer : stockAnswer;
    const { snapshot, rows, scope } = await rankingPage(metric, isCompany, 1, "krx-all");
    const nodes = rankingStructuredData({ scope, rows, publication, published: true, currentPage: 1,
      totalCount: snapshot.totalCount, marketCsv: null, basePath, scopeKey: "krx-all", metric });
    const list = (nodes.page ?? nodes.site["@graph"].find(node => node["@type"] === "WebPage")).mainEntity;
    const item = list.itemListElement[0];
    const path = new URL(item.url).pathname;
    const graph = detailWebPage({ answer, name: item.name, path, basic: false, links: [basePath, path, basePath + "?start=2019-01-01"],
      datasets: [{ "@id": item.url + "#history-download" }], sections: [{ id: "yearly", label: "연도별 기록" }] });
    assert.equal(graph.description, answer.metricPage.description);
    assert.equal(item.item.observationAbout["@id"], graph.about["@id"]);
    assert.equal(graph.mainEntity.observationAbout["@id"], answer.subjectId);
    assert.equal(graph.mainEntity.observationDate, day);
    assert.equal(graph.mainEntity.value, isCompany ? amount : "32.63");
    assert.equal(graph.mainEntity.unitText, isCompany ? "원" : "배");
    assert.equal(item.item.value, graph.mainEntity.value);
    assert.equal(graph.mentions[0].value, String(item.position));
    assert.equal(graph.mentions[0].unitText, "위");
    assert.equal(graph.hasPart[0]["@id"], item.url + "#history-download");
    assert.equal(graph.hasPart[1].url, item.url + "#yearly");
    assert.equal(graph.relatedLink.length, 1);
    assert.doesNotMatch(JSON.stringify(graph), /2019-01-01|public-calc/);
  }
});

test("missing, partial, non-current and non-public observations never turn into numeric answers or fresh ranks", () => {
  const { companySearchAnswer, securitySearchAnswer } = metadataFixture().load("lib/detail-search.ts");
  for (const change of [{ state: "unpublished" }, { marketcapCompleteness: "partial" }, { totalMarketcapDate: "2026-10-15" },
    { totalMarketcap: null }, { totalMarketcap: "-1" }, { publication: { ...publication, scopeKey: "kospi" } }]) {
    const data = sampleCompany();
    Object.assign(data.company, change);
    data.history[0].partial = true;
    const answer = companySearchAnswer(data);
    assert.deepEqual(answer.observations, []);
    assert.doesNotMatch(answer.metricPage.description, /1위|원|CSV/);
  }
  for (const change of [{ state: "unpublished" }, { historicalPeriod: true }, { perState: "source_missing" },
    { perDate: "2026-10-15" }, { per: "not a number" }, { publication: { ...publication, scopeKey: "kosdaq" } }]) {
    const data = sampleSecurity("per");
    Object.assign(data.security, change);
    const answer = securitySearchAnswer(data, "per");
    assert.deepEqual(answer.observations, []);
    assert.doesNotMatch(answer.metricPage.description, /32\.63|12위/);
  }
  for (const change of [{ state: "unpublished" }, { rankingState: "excluded" }, { currentRank: 0 },
    { valueObservedAt: "2026-10-15" }, { rankDate: "2026-10-15" }, { value: "32.64" },
    { publication: { ...publication, scopeKey: "kosdaq" } }, { publication: { ...publication, asOf: "2026-10-15" } }]) {
    const data = sampleSecurity("per");
    Object.assign(data.ranking, change);
    const answer = securitySearchAnswer(data, "per");
    assert.deepEqual(answer.observations.map(row => row.value), ["32.63"]);
    assert.doesNotMatch(answer.metricPage.description, /12위/);
  }
  const zero = sampleSecurity("dps");
  zero.security.dps = "0";
  zero.history[0].dps = "0";
  assert.match(securitySearchAnswer(zero, "dps").metricPage.description, /주당배당금 0원.*CSV/);
});

test("the ranking shares its identity across pages without importing other results or renumbering ties", () => {
  const { load } = metadataFixture();
  const { rankingStructuredData } = load("lib/ranking-structured-data.ts");
  const { createRankingRows } = load("lib/ranking-view.ts");
  function page(currentPage, items) {
    const rows = createRankingRows(items, "marketcap", "company");
    const nodes = rankingStructuredData({ scope: "company", metric: "marketcap", currentPage, basePath: "/marketcaps",
      totalCount: 33, marketCsv: null, published: true, scopeKey: "krx-all", publication, rows });
    return nodes.page ?? nodes.site["@graph"].find(node => node["@type"] === "WebPage");
  }
  const entry = (companyId, korName, marketcapRank) => ({ companyId, korName, marketcapRank,
    marketcap: amount, marketcapCompleteness: "complete", marketcapDate: day });
  const first = page(1, [entry("samsung", "삼성전자", 1)]);
  const second = page(2, [entry("lge", "LG전자", 21), { ...entry("other", "다른기업", 21), marketcapDate: "2026-10-15" }]);
  assert.equal(first.mainEntity["@id"], second.mainEntity["@id"]);
  assert.notEqual(first.url, second.url);
  assert.equal(second.mainEntity.numberOfItems, 33);
  assert.deepEqual(second.mainEntity.itemListElement.map(row => row.position), [21, 21]);
  assert.equal(second.mainEntity.itemListElement[1].item, undefined);
  assert.equal(second.mainEntity.itemListElement[0].item.value, amount);
  assert.match(second.description, /21위 LG전자/);
  assert.doesNotMatch(JSON.stringify(second), /삼성전자/);
  assert.doesNotMatch(JSON.stringify(first), /LG전자/);
});

test("metadata passes the same historical listing selection as the detail route", async () => {
  const { load, calls } = metadataFixture();
  await load("app/security/[secCode]/per/page.tsx").generateMetadata(pageProps(routeCode, { period: ["prior", "next"] }));
  assert.deepEqual(calls, [["stock", routeCode, "per", undefined, undefined, "prior"]]);
});

test("metadata omits download promises for a proven absence in the page snapshot", async () => {
  const { load, calls } = metadataFixture({ missingHistory: true });
  const { securityMetadata } = load("lib/business-metadata.ts");
  for (const code of [security.securityId, "KOSPI.005930"]) {
    calls.length = 0;
    const missing = await securityMetadata(code, "per");
    assertGraph(missing, `${origin}/security/KOSPI.005930/per/`);
    assert.match(missing.title, /005930.*PER 제공 여부/);
    assert.match(missing.description, /주가수익비율.*이력이 없습니다/);
    assert.doesNotMatch(missing.description, /CSV|내려받/);
    assert.deepEqual(calls, [["stock", code, "per"]]);
  }
  assert.match((await securityMetadata(security.securityId, "marketcap")).description, /수정주가·거래량 CSV/);
});

test("a unique market/ticker alias retains its original canonical while reused-code ambiguity stays unindexed", async () => {
  const unique = metadataFixture();
  const page = unique.load("app/security/[secCode]/pbr/page.tsx");
  const metadata = await page.generateMetadata(pageProps("KOSPI.005930"));
  assertGraph(metadata, `${origin}/security/KOSPI.005930/pbr/`);
  assert.deepEqual(unique.calls, [["stock", "KOSPI.005930", "pbr"]]);
  const ambiguous = metadataFixture({ ambiguous: true });
  const unavailable = await ambiguous.load("app/security/[secCode]/pbr/page.tsx").generateMetadata(pageProps("KOSPI.005930"));
  assert.equal(unavailable.title, "종목을 찾을 수 없습니다");
  assert.equal(unavailable.robots.index, false);
  assert.equal(unavailable.alternates.canonical, null);
});

test("actual company metadata names the company and resolves a security alias to original company canonical", async () => {
  for (const segment of ["(basic)", "marketcap"]) {
    const { load, calls } = metadataFixture();
    const page = load(`app/company/[secCode]/${segment}/page.tsx`);
    const metadata = await page.generateMetadata(pageProps("KOSPI.005930"));
    assertGraph(metadata, `${origin}/company/KOSPI.005930${segment === "marketcap" ? "/marketcap" : ""}/`);
    assert.equal(metadata.title, segment === 'marketcap' ? '삼성전자 회사 기업 합산 시가총액' : '삼성전자 회사 기업 개요');
    assert.deepEqual(calls, [["company", "KOSPI.005930"]]);
    assert.match(metadata.description, /^2026-10-16 .*기업 합산 시가총액 .*1위.*CSV/);
  }
});

test("dashboard and company aliases preserve site branding and explicit canonical routes", async () => {
  const { load } = metadataFixture();
  assertGraph(load("app/dashboard/page.tsx").metadata, `${origin}/dashboard/`);
  assert.equal(rootMetadata().alternates.canonical, origin);
  assert.equal(rootMetadata().keywords, undefined);
  assert.equal(rootMetadata().icons.icon.sizes, "192x192");
  assert.equal(load("app/robots.ts").default().sitemap, origin + "/sitemap.xml");
  const missing = load("app/not-found.tsx").metadata;
  assert.equal(missing.robots, null, "clear the layout's indexing directive so only Next's 404 noindex remains");
  assert.equal(missing.alternates.canonical, null);
  for (const route of ["app/(market)/page.tsx", "app/(market)/marketcaps/page.tsx"]) {
    const metadata = await load(route).generateMetadata({ searchParams: Promise.resolve({ revision: "9" }) });
    assertGraph(metadata, `${origin}/`);
    assert.match(metadata.title, /코스피·코스닥 기업 합산 시가총액 순위/);
    assert.match(metadata.title, /전 종목 주가 CSV 다운로드/);
    assert.match(metadata.description, /전 종목 주가·거래량.*7개.*한 파일.*엑셀/);
  }
});

test("Search Console verification is optional and limited to the canonical home and its aliases", async t => {
  const previous = process.env.GOOGLE_SITE_VERIFICATION;
  t.after(() => {
    if (previous === undefined) delete process.env.GOOGLE_SITE_VERIFICATION;
    else process.env.GOOGLE_SITE_VERIFICATION = previous;
  });
  const { rankingMetadata } = metadataFixture().load("lib/business-metadata.ts");
  process.env.GOOGLE_SITE_VERIFICATION = " ";
  assert.equal((await rankingMetadata(null, "/")).verification, undefined);
  process.env.GOOGLE_SITE_VERIFICATION = " test-token ";
  assert.deepEqual((await rankingMetadata(null, "/")).verification, { google: "test-token" });
  assert.equal((await rankingMetadata(null, "/marketcaps/2")).verification, undefined);
  assert.equal((await rankingMetadata("per", "/per")).verification, undefined);
});

test("all ranking metadata is route/scoped and page-specific while revision is omitted from canonical URLs", async () => {
  const { load, calls } = metadataFixture();
  for (const metric of ["marketcap", "per", "pbr", "eps", "bps", "div", "dps"]) {
    const first = await load(`app/(market)/${metric}/page.tsx`).generateMetadata({ searchParams: Promise.resolve({ scope: "kosdaq", revision: "9" }) });
    assertGraph(first, `${origin}/${metric}/?scope=kosdaq`);
    const second = await load(`app/(market)/${metric}/[page]/page.tsx`).generateMetadata({ params: Promise.resolve({ page: "2" }), searchParams: Promise.resolve({ scope: "kosdaq", revision: "10" }) });
    assertGraph(second, `${origin}/${metric}/2/?scope=kosdaq`);
    assert.match(first.title, /^코스닥 종목별 /);
    assert.notEqual(first.description, second.description);
    assert.equal(second.title, first.title + " · 2페이지");
    const scoped = await load(`app/(market)/${metric}/[page]/page.tsx`).generateMetadata({
      params: Promise.resolve({ page: "kospi~3" }), searchParams: Promise.resolve({ scope: "kosdaq" }),
    });
    assertGraph(scoped, `${origin}/${metric}/kospi~3/`);
    assert.match(scoped.title, /^코스피 종목별 .*3페이지$/);
    assert.deepEqual(calls.at(-1), ["ranking", metric, 3, "kospi", undefined]);
    assert.doesNotMatch(second.description, /32\.63|12위|CSV/);
  }
  const companyPageTwo = await load("app/(market)/marketcaps/[page]/page.tsx").generateMetadata({ params: Promise.resolve({ page: "2" }), searchParams: Promise.resolve({ revision: "9" }) });
  assertGraph(companyPageTwo, `${origin}/marketcaps/2/`);
  assert.match(companyPageTwo.title, /기업 합산 시가총액 순위 · 2페이지/);
});

test("missing identities and invalid codes expose no canonical metadata and do not fabricate financial values", async () => {
  const { load, calls } = metadataFixture({ absent: true });
  const missing = await load("app/security/[secCode]/marketcap/page.tsx").generateMetadata(pageProps("missing-security"));
  assert.equal(missing.robots.index, false);
  assert.equal(missing.alternates.canonical, null);
  assert.equal(missing.openGraph, null);
  const invalid = await load("app/company/[secCode]/(basic)/page.tsx").generateMetadata(pageProps("%invalid"));
  assert.equal(invalid.title, "회사를 찾을 수 없습니다");
  assert.equal(invalid.robots.index, false);
  assert.equal(invalid.alternates.canonical, null);
  assert.deepEqual(calls, [["stock", "missing-security", "marketcap"], ["company", "%invalid"]]);
});

test("export metadata reuses frozen identities and never rebuilds the entire route inventory per page", async () => {
  const { load } = createBusinessPageLoader({
    "../static-build/server": {
      isStaticBuild: () => true,
      getStaticSecurityDetail: (code, metric) => {
        const snapshot = sampleSecurity(metric, metric !== "per");
        if (code === security.securityId) snapshot.security.routeCode = null;
        return snapshot;
      },
      getStaticCompanyDetail: sampleCompany,
    },
    "./entity-route-inventory": { getEntityRouteInventory: () => assert.fail("unexpected inventory lookup") },
  });
  const { securityMetadata, companyMetadata } = load("lib/business-metadata.ts");
  assertGraph(await securityMetadata("KOSPI.005930", "per"), `${origin}/security/KOSPI.005930/per/`);
  assertGraph(await securityMetadata(security.securityId, "per"), `${origin}/security/${security.securityId}/per/`);
  const missing = await securityMetadata("KOSPI.005930", "pbr");
  assertGraph(missing, `${origin}/security/KOSPI.005930/pbr/`);
  assert.match(missing.title, /005930.*PBR 제공 여부/);
  assert.match(missing.description, /주가순자산비율.*이력이 없습니다/);
  assert.doesNotMatch(missing.description, /CSV|내려받/);
  assertGraph(await companyMetadata(company.companyId, true), `${origin}/company/KOSPI.005930/marketcap/`);
});

test("initial detail HTML includes canonical breadcrumbs even before shared JSON loads", async (t) => {
  const mode = process.env.NEXT_OUTPUT_MODE;
  t.after(() => {
    if (mode === undefined) delete process.env.NEXT_OUTPUT_MODE;
    else process.env.NEXT_OUTPUT_MODE = mode;
  });
  process.env.NEXT_OUTPUT_MODE = "export";
  const name = "예시</script><script>bad()";
  const routeCode = "KOSPI.005930";
  const snapshot = {
    security: { ...security, routeCode, korName: name, state: "unpublished", company: null, availableMetrics: [] },
    company: { ...company, routeCode, companyKorName: "삼성전자", state: "unpublished", company,
      registeredHistory: [], aggregatedHistory: [], securities: [] },
    history: [], companySecs: [], neighbors: [], ranking: null, priceHistory: [],
  };
  const loader = createBusinessPageLoader({
    "next/navigation": { usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({}) },
    "@/lib/static-build/server": {
      isStaticBuild: () => true, getStaticCompanyLogoKeys: () => new Map(),
      getStaticDetailAssets: () => ({ metrics: { per: "/per" }, company: "/company-history", prices: "/prices" }),
    },
    "@/lib/data/detail-snapshot": { getSecurityDetailSnapshot: async () => snapshot, getCompanyDetailSnapshot: async () => snapshot },
  });
  for (const [page, paths] of [
    ["security/[secCode]/per", ["/", "/per/", "/security/KOSPI.005930/per/"]],
    ["company/[secCode]/marketcap", ["/", "/company/KOSPI.005930/marketcap/"]],
  ]) {
    const { html } = await loader.renderRoute("app/" + page + "/page.tsx", { params: { secCode: routeCode } });
    const scripts = JSDOM.fragment(html).querySelectorAll('script[type="application/ld+json"]');
    assert.equal(scripts.length, 2);
    for (const script of scripts) assert.doesNotMatch(script.textContent, /</);
    const web = JSON.parse(scripts[1].textContent);
    assert.equal(web["@type"], "WebPage");
    assert.equal(web.mainEntity, undefined);
    assert.equal(web.url, origin + paths.at(-1));
    const data = JSON.parse(scripts[0].textContent);
    assert.equal(data["@type"], "BreadcrumbList");
    assert.equal(data["@id"], web.breadcrumb["@id"]);
    assert.deepEqual(data.itemListElement.map(entry => entry.item), paths.map(path => origin + path));
    assert.deepEqual(data.itemListElement.map(entry => entry.position), paths.map((_, index) => index + 1));
    if (page.startsWith("security")) {
      assert.ok(data.itemListElement.at(-1).name.includes(name));
      assert.doesNotMatch(html, /id="history-download"/);
    }
  }
});
