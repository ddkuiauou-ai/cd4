import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";
import { getPostgresConnection } from "../db/connection.ts";

const endpoint = "https://engopendart.fss.or.kr/engapi/fnlttMultiAcnt.json";
const accountMetrics = {
  BS: new Map([["Total assets", "assets"], ["Total liabilities", "liabilities"], ["Total equity", "equity"]]),
  IS: new Map([
    ["Sales", "revenue"],
    ["Operating revenue", "operating_revenue"],
    ["Operating income", "operating_profit"],
    ["Operating income(loss)", "operating_profit"],
    ["Profit", "net_income"],
    ["Profit(loss)", "net_income"],
    ["Interest earning", "interest_revenue"],
    ["Net interest profit and loss", "net_interest_income"],
    ["Net fee income", "net_fee_income"],
  ]),
};
accountMetrics.CIS = accountMetrics.IS;

const issuerCode = /^[0-9]{8}$/;
const tickerCode = /^[0-9A-Z]{6}$/;
const filingCode = /^[0-9]{14}$/;
const sourceDate = /^([0-9]{4}\.[0-9]{2}\.[0-9]{2})(?: Current| ~ ([0-9]{4}\.[0-9]{2}\.[0-9]{2}))?$/;
const sourceNumber = /^[+-]?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?$/;
const keyColumns = ["corporation_code", "receipt_number", "business_year", "statement_scope", "statement_code",
  "account_order", "account_name"];
const valueColumns = ["company_id", "source_stock_code", "report_code", "metric", "current_term_name",
  "current_term_period", "period_start", "period_end", "currency", "raw_amount", "amount", "source_ref"];
const sourceColumns = ["source_sha256", "source_row_number", "observed_at"];
const columns = [...keyColumns, ...valueColumns, ...sourceColumns];

const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const json = async file => JSON.parse(await readFile(file, "utf8"));
const keyOf = row => JSON.stringify(keyColumns.map(column => row[column]));
const valuesOf = row => JSON.stringify(valueColumns.map(column => row[column]));

function day(value) {
  const iso = value.replaceAll(".", "-");
  const parsed = new Date(iso);
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== iso) throw new Error("Invalid source date.");
  return iso;
}

function fact(raw, issuer, metric, metadata, ordinal, date) {
  if (!filingCode.test(raw.rcept_no) || !["CFS", "OFS"].includes(raw.fs_div)
    || typeof raw.ord !== "string" || !raw.ord.trim()
    || typeof raw.thstrm_nm !== "string" || !/^[A-Z]{3}$/.test(raw.currency)) {
    throw new Error("Unknown annual fact structure.");
  }
  const text = raw.thstrm_amount;
  const amount = text == null || text === "-" || text === "" ? null : text;
  if (amount !== null && (typeof amount !== "string" || !sourceNumber.test(amount))) {
    throw new Error("Unrecognized current-term amount.");
  }
  return {
    corporation_code: raw.corp_code,
    receipt_number: raw.rcept_no,
    business_year: metadata.year,
    company_id: issuer.company_id,
    source_stock_code: raw.stock_code || null,
    report_code: raw.reprt_code,
    statement_scope: raw.fs_div,
    statement_code: raw.sj_div,
    account_order: raw.ord,
    account_name: raw.account_nm,
    metric,
    current_term_name: raw.thstrm_nm,
    current_term_period: raw.thstrm_dt,
    period_start: date[2] ? day(date[1]) : null,
    period_end: day(date[2] ?? date[1]),
    currency: raw.currency,
    raw_amount: text ?? null,
    // Send decimal text to PostgreSQL so amounts retain precision beyond JavaScript's safe integer range.
    amount: amount === null ? null : amount.replaceAll(",", ""),
    source_ref: `https://englishdart.fss.or.kr/dsbh001/main.do?rcpNo=${raw.rcept_no}`,
    source_sha256: metadata.sha256,
    source_row_number: ordinal,
    observed_at: metadata.observed_at,
  };
}

function getRoster(rows) {
  const roster = new Map();
  for (const row of rows) {
    if (!issuerCode.test(row.corp_code) || !tickerCode.test(row.stock_code)
      || typeof row.company_id !== "string" || !row.company_id || roster.has(row.corp_code)) {
      throw new Error("Ambiguous or invalid reviewed issuer roster.");
    }
    roster.set(row.corp_code, row);
  }
  return roster;
}

async function loadFacts(directory, roster) {
  const files = (await readdir(directory)).filter(name => /^\d{4}-\d{2}\.meta\.json$/.test(name)).sort();
  if (!files.length) throw new Error("No original major-account responses were provided.");
  const rows = new Map();
  const coverage = new Map();
  const excluded = { year: 0, periodYear: 0, report: 0, ticker: 0, duplicate: 0, conflicting: 0 };
  const conflictKeys = new Set();
  for (const filename of files) {
    const metadata = await json(join(directory, filename));
    const scope = new Set(metadata.scope_corp_codes);
    const bytes = await readFile(join(directory, filename.replace(".meta", "")));
    if (metadata.source_ref !== endpoint || !filename.startsWith(`${metadata.year}-`)
      || !Number.isInteger(metadata.year) || metadata.year < 2015
      || !scope.size || scope.size > 100 || scope.size !== metadata.scope_corp_codes.length
      || ![...scope].every(code => roster.has(code))
      || digest(bytes) !== metadata.sha256 || !Number.isFinite(Date.parse(metadata.observed_at))) {
      throw new Error(`Invalid original response metadata for ${filename}.`);
    }
    const response = JSON.parse(bytes);
    const rawRows = response.list ?? [];
    if (!Array.isArray(rawRows) || !["000", "013"].includes(response.status)
      || (response.status === "000") !== Boolean(rawRows.length)) {
      throw new Error(`Invalid original response status for ${filename}.`);
    }
    const counts = coverage.get(metadata.year) ?? { batches: 0, noData: 0, raw: 0, facts: 0 };
    counts.batches++;
    counts.noData += Number(response.status === "013");
    counts.raw += rawRows.length;
    coverage.set(metadata.year, counts);
    for (const [index, raw] of rawRows.entries()) {
      if (!scope.has(raw.corp_code)) throw new Error(`Unexpected issuer in ${filename}.`);
      if (String(metadata.year) !== raw.bsns_year) { excluded.year++; continue; }
      if (raw.reprt_code !== "11011") { excluded.report++; continue; }
      const date = sourceDate.exec(raw.thstrm_dt);
      if (!date) throw new Error("Unrecognized reporting period.");
      if ((date[2] ?? date[1]).slice(0, 4) !== raw.bsns_year) { excluded.periodYear++; continue; }
      const issuer = roster.get(raw.corp_code);
      if (raw.stock_code && raw.stock_code !== issuer.stock_code) { excluded.ticker++; continue; }
      const metric = accountMetrics[raw.sj_div]?.get(raw.account_nm);
      if (!metric) continue;
      const observation = fact(raw, issuer, metric, metadata, index + 1, date);
      const identity = keyOf(observation);
      const previous = rows.get(identity);
      if (conflictKeys.has(identity)) continue;
      if (!previous) rows.set(identity, observation);
      else if (valuesOf(previous) === valuesOf(observation)) excluded.duplicate++;
      else {
        // Once a key has conflicting values, exclude it even if a later batch repeats one of them.
        conflictKeys.add(identity);
        rows.delete(identity);
      }
    }
  }
  excluded.conflicting = conflictKeys.size;
  for (const row of rows.values()) coverage.get(row.business_year).facts++;
  return { facts: [...rows.values()], coverage: Object.fromEntries(coverage), excluded };
}

async function save(db, facts) {
  if (!facts.length) throw new Error("Cannot import an empty fact list.");
  return db.begin(async tx => {
    const [{ database }] = await tx`select current_database() as database`;
    if (database !== "dcd") throw new Error("The research import requires the DCD database.");
    // Serialize imports across the existing-fact comparison and insert.
    await tx`select pg_advisory_xact_lock(hashtext('cd_dart_annual_research_import'))`;
    await tx`create temp table dart_annual_stage
      (like cd_company_research.dart_annual_account_fact including constraints) on commit drop`;
    const sqlList = names => names.reduce((list, name) => list ? tx`${list}, ${tx(name)}` : tx`${tx(name)}`, null);
    const fields = sqlList(columns);
    for (let start = 0; start < facts.length; start += 4000) {
      await tx`insert into dart_annual_stage (${fields})
        select ${fields} from jsonb_populate_recordset(null::dart_annual_stage, ${tx.json(facts.slice(start, start + 4000))})`;
    }
    const [{ conflict }] = await tx`select count(*)::int as conflict
      from dart_annual_stage s join cd_company_research.dart_annual_account_fact t using (${sqlList(keyColumns)})
      where (s.company_id, s.source_stock_code, s.report_code, s.metric, s.current_term_name, s.current_term_period,
        s.period_start, s.period_end, s.currency, s.raw_amount, s.amount, s.source_ref) is distinct from
        (t.company_id, t.source_stock_code, t.report_code, t.metric, t.current_term_name, t.current_term_period,
          t.period_start, t.period_end, t.currency, t.raw_amount, t.amount, t.source_ref)`;
    if (conflict) throw new Error(`${conflict} existing fact values changed under the same receipt and account identity.`);
    const result = await tx`insert into cd_company_research.dart_annual_account_fact (${fields})
      select ${fields} from dart_annual_stage on conflict do nothing`;
    return result.count;
  });
}

const [directory, rosterFile, mode] = process.argv.slice(2);
if (!directory || !rosterFile || (mode && mode !== "--write")) {
  throw new Error("Usage: bun run scripts/import-dart-annual-research.mjs RESPONSE_DIR REVIEWED_ROSTER [--write]");
}
const roster = getRoster(await json(rosterFile));
const { facts, coverage, excluded } = await loadFacts(directory, roster);
console.log(JSON.stringify({ issuersRequested: roster.size, facts: facts.length, coverage, excluded }));
if (mode === "--write") {
  const connection = getPostgresConnection(process.env);
  const configuration = { max: 1, connect_timeout: 10 };
  const db = "url" in connection ? postgres(connection.url, configuration) : postgres({ ...connection, ...configuration });
  try {
    console.log(JSON.stringify({ inserted: await save(db, facts) }));
  } catch (error) {
    console.error("DART annual-account transaction rolled back.", error.code ?? error.message);
    process.exitCode = 1;
  } finally {
    await db.end({ timeout: 5 });
  }
}
