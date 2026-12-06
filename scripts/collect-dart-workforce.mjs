import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { explicitEmployeeCoverage } from "./dart-workforce-counts.mjs";

const [directory, rosterFile, scope = "recent"] = process.argv.slice(2);
if (!directory || !rosterFile || !["recent", "annual", "fallback", "officers", "staff-current"].includes(scope)) {
  throw new Error("Usage: node scripts/collect-dart-workforce.mjs DIRECTORY CORP_CODES_JSON [recent|annual|fallback|officers|staff-current]");
}
const roster = new Set(JSON.parse(await readFile(rosterFile, "utf8")));
if (!roster.size || [...roster].some(value => !/^\d{8}$/.test(value))) throw new Error("Invalid DART cohort.");
await mkdir(directory, { recursive: true });

const recent = [[2026, "11014"], [2026, "11012"], [2026, "11013"], [2026, "11011"]];
const periods = scope === "recent" ? [
  ...recent.flatMap(([year, report]) => ["B", "U"].map(kind => [year, report, kind])),
  [2026, "11014", "K"], [2025, "11011", "B"], [2025, "11011", "U"],
] : scope === "annual" ? [2024, 2023, 2022].map(year => [year, "11011", "B"])
  : scope === "officers" ? [[2026, "11014", "K"]]
  : scope === "staff-current" ? [[2026, "11014", "B"],[2026, "11012", "B"],[2025, "11011", "B"]] : [
  [2026, "11012", "K"], [2026, "11013", "K"], [2026, "11011", "K"], [2025, "11011", "K"],
  ...[2024, 2023, 2022].map(year => [year, "11011", "U"]),
];
const root = "https://opendart.fss.or.kr/disclosureinfo/biz/";
const kindNames = { B: "employee_status", U: "unregistered_compensation", K: "executive_roster" };
// The per-run key deduplicates officers in memory. The saved dataset contains only roster totals.
const hmacKey = randomBytes(32);
let nextRequest = 0;

function htmlText(raw) {
  return raw.replace(/<br\s*\/?\s*>/gi, " ").replace(/<[^>]*>/g, "").replace(
    /&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (_, value) => {
      const names = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
      if (value in names) return names[value];
      const hex = value.startsWith("#x");
      return value.startsWith("#") ? String.fromCodePoint(Number.parseInt(value.slice(hex ? 2 : 1), hex ? 16 : 10)) : " ";
    },
  ).replace(/\s+/g, " ").trim();
}

function count(raw) {
  if (raw === "" || /^[-–—]$/.test(raw)) return null;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw)) return null;
  const number = Number(raw.replaceAll(",", ""));
  return Number.isSafeInteger(number) ? number : null;
}

function employee(cells) {
  return {
    segment: cells[2], sex: cells[3], legacy_regular_count: count(cells[4]),
    legacy_contract_count: count(cells[5]), legacy_other_count: count(cells[6]),
    permanent_count: count(cells[7]), permanent_part_time_count: count(cells[8]),
    fixed_term_count: count(cells[9]), fixed_term_part_time_count: count(cells[10]),
    total_count: count(cells[11]), workforce_coverage: explicitEmployeeCoverage(cells[15]),
  };
}

function executive(cells) {
  const name = cells[2].normalize("NFKC").replace(/\s/g, "");
  const birth = cells[4].replace(/\D/g, "");
  const sex = cells[3].replace(/\s/g, "");
  const status = cells[6];
  const registration = /미등기|비등기|등기\s*아님/.test(status) ? "unregistered" :
    /등기|사내이사|사외이사|독립이사|기타비상무이사|^감사$/.test(status) ? "registered" : "unknown";
  const type = /비상근/.test(cells[7]) ? "non_full_time" : /상근/.test(cells[7]) ? "full_time" : "unknown";
  return {
    signature: name && name !== "-" && /^\d{6}$/.test(birth)
      ? createHmac("sha256", hmacKey).update(JSON.stringify([name, birth, sex])).digest("hex") : null,
    named: Boolean(name && name !== "-"), registration, type,
  };
}

function readPage(html, kind) {
  const header = html.match(/<thead>[\s\S]*?<\/thead>/)?.[0] ?? "";
  const requiredHeader = { B: ["사업부문", "기간제", "합계"], U: ["구분", "인원수"], K: ["성명", "등기임원 여부", "상근여부"] };
  if (!requiredHeader[kind].every(label => htmlText(header).includes(label))) throw new Error("Unexpected DART table headings.");
  const entries = [];
  let sourceRows = 0;
  for (const [, fragment] of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const corporation = fragment.match(/openCorpInfo\('([0-9]{8})'\)/)?.[1];
    if (!corporation) continue;
    sourceRows++;
    if (!roster.has(corporation)) continue;
    const receipt = fragment.match(/openReportViewerDetail\('([0-9]{14})'/)?.[1];
    const cells = [...fragment.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(([, value], index) =>
      kind === "K" && index > 7 ? "" : htmlText(value));
    if (cells.length !== ({ B: 16, U: 7, K: 13 })[kind] || !receipt || !/^\d{4}-\d{2}-\d{2}$/.test(cells[1])) {
      throw new Error("Unexpected DART workforce row shape.");
    }
    const values = kind === "B" ? employee(cells) : kind === "U" ? {
      label: cells[2], total_count: count(cells[3]),
    } : executive(cells);
    entries.push({ corporation_code: corporation, receipt_number: receipt, observed_on: cells[1], values });
  }
  const total = html.match(/\[총\s*([\d,]+)\s*건\]/)?.[1];
  if (!total && sourceRows) throw new Error("DART search omitted its total.");
  if (!total && !/조회된 자료가 없|조회된 데이터가 없|검색된 자료가 없|조회 결과가 없/.test(html)) {
    throw new Error("DART search omitted its paging status.");
  }
  return { total: total ? Number(total.replaceAll(",", "")) : 0, sourceRows, entries };
}

async function page(year, report, kind, pageIndex) {
  const requestTime = Math.max(nextRequest, Date.now());
  nextRequest = requestTime + 175;
  await delay(Math.max(0, requestTime - Date.now()));
  const body = new URLSearchParams({
    pageIndex: String(pageIndex), pageSize: "10", pageUnit: "10", recordCountPerPage: "100",
    sortStdr: "crp", sortOrdr: "asc", sumSortStdr: "", sumSortOrdr: "asc", textCrpCik: "", textCrpNm: "",
    selectYear: String(year), reportCode: report, corpTypeAll: "1", gubun: kind,
  });
  for (const market of "PANE") body.append("corpType", market);
  const response = await fetch(root + "list.do", {
    method: "POST", body, redirect: "error", signal: AbortSignal.timeout(25000),
    headers: { Origin: "https://opendart.fss.or.kr", Referer: root + "main.do", "X-Requested-With": "XMLHttpRequest" },
  });
  if (!response.ok) throw new Error(`DART list returned HTTP ${response.status}.`);
  return readPage(await response.text(), kind);
}

function executiveSummary(rows) {
  const names = rows.filter(row => row.named);
  const people = new Map();
  for (const row of names) {
    if (!row.signature) continue;
    const person = people.get(row.signature) ?? { registration: new Set(), type: new Set() };
    person.registration.add(row.registration);
    person.type.add(row.type);
    people.set(row.signature, person);
  }
  const complete = names.length > 0 && names.every(row => row.signature);
  const countClass = (field, value) => complete && [...people.values()].every(person =>
    person[field].size === 1 && !person[field].has("unknown")) ? [...people.values()].filter(person => person[field].has(value)).length : null;
  return {
    roster_source_rows: rows.length,
    named_roster_rows: names.length,
    executive_count: complete ? people.size : null,
    registered_executive_count: countClass("registration", "registered"),
    roster_unregistered_executive_count: countClass("registration", "unregistered"),
    full_time_executive_count: countClass("type", "full_time"),
    non_full_time_executive_count: countClass("type", "non_full_time"),
  };
}

async function collect(year, report, kind) {
  const output = join(directory, `${year}-${report}-${kind}.json`);
  const date = new Date().toISOString();
  try {
    await readFile(output);
    return;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const first = await page(year, report, kind, 1);
  const pageCount = Math.ceil(first.total / 100);
  const results = [first];
  let cursor = 2;
  async function worker() {
    while (cursor <= pageCount) {
      const ordinal = cursor++;
      let attempt = 0;
      while (true) {
        try {
          const result = await page(year, report, kind, ordinal);
          // Check the page count before using the rows selected for the reviewed cohort.
          if (result.total !== first.total || result.sourceRows !== Math.min(100, first.total - (ordinal - 1) * 100)) {
            throw new Error("DART counts changed during paging.");
          }
          results[ordinal - 1] = result;
          break;
        } catch (error) {
          if (++attempt === 3 || /HTTP (401|403|429)/.test(error.message)) throw error;
          await delay(1000 * attempt);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  if (results.reduce((sum, result) => sum + result.sourceRows, 0) !== first.total) {
    throw new Error("Incomplete DART workforce report.");
  }
  const reports = new Map();
  for (const row of results.flatMap(result => result.entries)) {
    const identity = JSON.stringify([row.corporation_code,row.receipt_number,row.observed_on]);
    const reportRows = reports.get(identity) ?? { corporation_code: row.corporation_code,
      receipt_number: row.receipt_number, observed_on: row.observed_on, rows: [] };
    reportRows.rows.push(row.values);
    reports.set(identity, reportRows);
  }
  const sanitized = [...reports.values()].map(({ rows, ...identity }) => ({ ...identity,
    ...(kind === "K" ? { executive: executiveSummary(rows) } : { rows }),
  }));
  const digest = createHash("sha256").update(JSON.stringify(sanitized)).digest("hex");
  const data = { year, report_code: report, kind: kindNames[kind], retrieved_at: date, coverage_rule: "explicit_v2",
    source_ref: root + "main.do", source_rows: first.total, report_count: sanitized.length, sanitized_sha256: digest, reports: sanitized };
  const temporary = `${output}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(data), { flag: "wx" });
  await rename(temporary, output);
  console.log(JSON.stringify({ year, report, kind, source_rows: first.total, reports: sanitized.length }));
}

for (const [year, report, kind] of periods.sort((a,b) => Number(b[0] === 2026 && b[1] === "11014") - Number(a[0] === 2026 && a[1] === "11014"))) {
  try {
    await collect(year, report, kind);
  } catch (error) {
    console.error(JSON.stringify({ year, report, kind, failure: error.message }));
    if (/HTTP (401|403|429)/.test(error.message)) break;
    process.exitCode = 1;
  }
}
