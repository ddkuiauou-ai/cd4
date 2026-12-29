const assert = require("node:assert/strict");
const test = require("node:test");
const { renderToReadableStream } = require("react-dom/server");
const { createBusinessPageLoader } = require("./helpers/business-page-loader.cjs");
const { siteOrigin } = require("../config/site-origin.cjs");

const { load } = createBusinessPageLoader();
const { csvCoverage, priceCsvRows, historyCsvRows } = load("lib/csv/detail.ts");
const { detailDatasets } = load("lib/detail-structured-data.ts");
const { jsonLd } = load("lib/structured-data.ts");
const { prepareDetailAnalysis } = load("components/detail-analysis.ts");

test("the CSV date range and count match the exported rows, including blank values and real zero", () => {
  const rows = [
    { date: "2026-10-01", per: "0", perState: "provided", close: "50" },
    { date: "2026-09-31", per: "1", close: "10" },
    { date: "2026-10-08", per: null, perState: "source_missing", close: null },
  ];
  const input = { metric: "per", security: null, company: null, search: { start: "2026-10-08" },
    sourceHistory: rows, prices: rows, history: [{ date: "2026-10-01", value: "0" }, { date: "2026-10-08", value: null }] };
  const { historyCsv, priceCsv } = prepareDetailAnalysis(input);
  assert.deepEqual(historyCsv, { start: "2026-10-01", end: "2026-10-08", count: 2 });
  assert.equal(historyCsv.count, historyCsvRows(input).length);
  assert.equal(priceCsv, undefined);
  assert.equal(csvCoverage(rows).count, priceCsvRows(rows).length);
  assert.equal(csvCoverage([]), undefined);
  assert.equal(prepareDetailAnalysis({ ...input, history: [{ date: "2026-10-01", value: null }] }).historyCsv, undefined);
  const partial = [{ date: "2026-10-01", value: "300", partial: true }];
  const company = prepareDetailAnalysis({ ...input, metric: "marketcap", companyPage: true, history: partial });
  assert.equal(company.hasHistory, true);
  assert.equal(company.historyCsv, undefined);
});

test("security price and metric histories keep separate coverage and never invent file URLs", () => {
  const basis = { path: "/security/KOSPI.005930/marketcap", name: "사례</script>", companyPage: false,
    ticker: "005930", metric: "marketcap" };
  assert.deepEqual(detailDatasets(basis), []);
  const historyCsv = { start: "2026-09-02", end: "2026-10-08", count: 20 };
  const priceCsv = { start: "2026-10-08", end: "2026-10-08", count: 1 };
  const data = detailDatasets({ ...basis, historyCsv, priceCsv });
  assert.doesNotMatch(jsonLd(data).__html, /</);
  assert.deepEqual(data.map(row => row.temporalCoverage), ["2026-09-02/2026-10-08", "2026-10-08"]);
  for (const entry of data) {
    assert.equal(entry.url, siteOrigin + basis.path + "/");
    assert.equal(entry["@type"], "Dataset");
    assert.match(entry.name, /005930/);
    assert.ok(entry.description.length >= 50);
    assert.equal(entry.distribution, undefined);
  }
  assert.deepEqual(data[1].variableMeasured, Object.keys(priceCsvRows([{ date: priceCsv.start }])[0]).slice(1));
  const company = detailDatasets({ ...basis, path: "/company/KOSPI.005930/marketcap", companyPage: true, priceCsv, historyCsv });
  assert.equal(company.length, 1);
  assert.match(company[0].description, /대표 보통주 수정종가.*부분 합계/);
});

test("a large streamed company page restores exact series from a single public snapshot", async () => {
  const registered = Array.from({ length: 3200 }, (_, index) => ({
    date: new Date(Date.UTC(2010, 0, 1 + index)).toISOString().slice(0, 10),
    totalMarketcap: index === 0 ? null : index === 1 ? "0" : "9007199254740993123",
    securitiesBreakdown: { A: "9007199254740993123" }, observedCount: 1, targetCount: 2,
    observedSecurityIds: ["A"], partial: index === 0,
  }));
  const company = { companyId: "issuer", registeredHistory: registered, aggregatedHistory: registered,
    securities: [], company: null, resultSourceRef: "private-reference" };
  const snapshot = { company, security: null, history: registered.slice(), priceHistory: [],
    neighbors: [], companySecs: [], ranking: null };
  let restored;
  const page = createBusinessPageLoader({
    "@/lib/data/detail-snapshot": { getCompanyDetailSnapshot: async () => snapshot },
    "./company-detail-client": { CompanyDetailClient: props => { restored = props; return "기업 합산"; } },
  });
  const element = await page.load("components/restored-detail-page.tsx").RestoredCompanyDetail({ code: "issuer" });
  assert.ok(element.props.data instanceof Uint8Array);
  assert.ok(element.props.data.byteLength < 100_000);
  assert.equal(await new Response(await renderToReadableStream(element)).text(), "기업 합산");
  assert.deepEqual(restored.sourceHistory, registered);
  assert.equal(restored.company.registeredHistory, restored.company.aggregatedHistory);
  assert.equal(restored.sourceHistory, restored.company.registeredHistory);
  assert.deepEqual(restored.history.map(row => row.value), registered.map(row => row.totalMarketcap));
  assert.equal(restored.company.resultSourceRef, undefined);
});
