import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";
import { getPostgresConnection } from "../db/connection.ts";
import { workforceCounts } from "./dart-workforce-counts.mjs";

const identityColumns = ["corporation_code", "receipt_number", "observed_on", "source_kind"];
const valueColumns = [
  "business_year", "report_code", "filed_on", "count_method", "source_row_count", "employee_count",
  "employee_permanent_count", "employee_permanent_part_time_count", "employee_fixed_term_count",
  "employee_fixed_term_part_time_count", "employee_legacy_regular_count", "employee_legacy_contract_count",
  "employee_legacy_other_count", "employee_male_count", "employee_female_count", "employee_unregistered_executive_coverage",
  "executive_count", "executive_named_roster_rows", "executive_registered_count", "executive_unregistered_roster_count",
  "executive_full_time_count", "executive_non_full_time_count", "unregistered_executive_compensation_count", "source_ref",
];
const columns = [...identityColumns,"company_id", ...valueColumns, "source_dataset_sha256", "retrieved_at"];
const enrichableColumns = ["employee_unregistered_executive_coverage","executive_registered_count","executive_unregistered_roster_count"];
const stableColumns = valueColumns.filter(column => !enrichableColumns.includes(column));
const sourceKinds = { B: "employee_status", U: "unregistered_compensation", K: "executive_roster" };
const sourceRef = "https://opendart.fss.or.kr/disclosureinfo/biz/main.do";
const readJson = async path => JSON.parse(await readFile(path, "utf8"));

function isoDay(value) {
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

function summary(dataset, report) {
  const receipt = report.receipt_number;
  if (typeof receipt !== "string" || !/^\d{14}$/.test(receipt) || !/^\d{8}$/.test(report.corporation_code)) {
    throw new Error("Invalid DART workforce identity.");
  }
  const filed = `${receipt.slice(0, 4)}-${receipt.slice(4, 6)}-${receipt.slice(6, 8)}`;
  if (!isoDay(report.observed_on) || !isoDay(filed) || report.observed_on > filed) {
    throw new Error("Invalid DART workforce observation or filing day.");
  }
  // Older datasets may infer coverage. Keep it unknown unless the explicit-note rule was used.
  const sanitized = dataset.kind === "employee_status" && dataset.coverage_rule !== "explicit_v2"
    ? { ...report, rows: report.rows.map(row => ({ ...row, workforce_coverage: "unspecified" })) } : report;
  return {
    corporation_code: report.corporation_code, receipt_number: receipt, business_year: dataset.year,
    report_code: dataset.report_code, observed_on: report.observed_on, filed_on: filed, source_kind: dataset.kind,
    ...workforceCounts(dataset.kind, sanitized), source_ref: "https://dart.fss.or.kr/dsaf001/main.do?rcpNo=" + receipt,
    source_dataset_sha256: dataset.sanitized_sha256, retrieved_at: dataset.retrieved_at,
  };
}

async function load(directory, rosterFile) {
  const cohort = new Set(await readJson(rosterFile));
  if (!cohort.size || [...cohort].some(code => !/^\d{8}$/.test(code))) throw new Error("Invalid DART workforce cohort.");
  const rows = new Map();
  const filenames = (await readdir(directory)).filter(name => /^\d{4}-1101[1-4]-[BUK]\.json$/.test(name));
  for (const filename of filenames) {
    const data = await readJson(join(directory, filename));
    const [year, report, kind] = filename.slice(0, -5).split("-");
    const historicalApi = data.year >= 2015 && data.year <= 2021 && kind === "B" && report === "11011"
      && data.source_ref === "https://opendart.fss.or.kr/api/empSttus.json";
    if (data.year !== Number(year) || data.report_code !== report || sourceKinds[kind] !== data.kind
      || (data.source_ref !== sourceRef && !historicalApi) || !Number.isFinite(Date.parse(data.retrieved_at))
      || !Array.isArray(data.reports) || data.report_count !== data.reports.length
      || createHash("sha256").update(JSON.stringify(data.reports)).digest("hex") !== data.sanitized_sha256) {
      throw new Error("Invalid DART workforce dataset metadata.");
    }
    for (const item of data.reports) {
      if (!cohort.has(item.corporation_code)) throw new Error("DART workforce issuer is outside the reviewed cohort.");
      const row = summary(data,item);
      const identity = JSON.stringify(identityColumns.map(key => row[key]));
      const previous = rows.get(identity);
      if (previous && JSON.stringify(valueColumns.map(key => previous[key])) !== JSON.stringify(valueColumns.map(key => row[key]))) {
        throw new Error("Conflicting DART workforce report sections.");
      }
      if (!previous) rows.set(identity, row);
    }
  }
  if (!rows.size) throw new Error("No official DART workforce observations to import.");
  return [...rows.values()];
}

async function save(db, rows) {
  return db.begin(async tx => {
    const [{ database }] = await tx`select current_database() as database`;
    if (database !== "dcd") throw new Error("The workforce import requires the development DCD database.");
    // Serialize imports across the conflict check, insert, and enrichment.
    await tx`select pg_advisory_xact_lock(hashtext('cd_dart_workforce_import'))`;
    await tx`create temp table workforce_stage
      (like cd_company_research.dart_workforce_observation including constraints) on commit drop`;
    const quoted = names => names.reduce((list, name) => list ? tx`${list}, ${tx(name)}` : tx`${tx(name)}`, null);
    const fieldList = quoted(columns);
    for (let start = 0; start < rows.length; start += 3000) {
      await tx`insert into workforce_stage (${fieldList})
        select ${fieldList} from jsonb_populate_recordset(null::workforce_stage, ${tx.json(rows.slice(start,start+3000))})`;
    }
    await tx`
      with stable_company as (
        select source_entity_id, min(company_id) as company_id
        from cd_company_research.company_profile_observation
        where source in ('DART_COMPANY','DART_COMPANY_EN') and company_id is not null
        group by source_entity_id having count(distinct company_id) = 1
      )
      update workforce_stage s set company_id = x.company_id from stable_company x where x.source_entity_id = s.corporation_code
    `;
    const fields = (alias, names) => names.reduce((list, name) => list
      ? tx`${list}, ${tx(alias+"."+name)}` : tx`${tx(alias+"."+name)}`, null);
    const [{ conflicts }] = await tx`select count(*)::int conflicts
      from workforce_stage s join cd_company_research.dart_workforce_observation o using (${quoted(identityColumns)})
      where (${fields("s",stableColumns)}) is distinct from (${fields("o",stableColumns)})
         or (s.executive_registered_count is not null and o.executive_registered_count is not null
             and s.executive_registered_count <> o.executive_registered_count)
         or (s.executive_unregistered_roster_count is not null and o.executive_unregistered_roster_count is not null
             and s.executive_unregistered_roster_count <> o.executive_unregistered_roster_count)
         or (s.employee_unregistered_executive_coverage <> 'unspecified'
             and o.employee_unregistered_executive_coverage <> 'unspecified'
             and s.employee_unregistered_executive_coverage <> o.employee_unregistered_executive_coverage)
         or (s.company_id is not null and o.company_id is not null and s.company_id <> o.company_id)`;
    if (conflicts) throw new Error("Workforce values changed under the same receipt and section.");
    const inserted = await tx`insert into cd_company_research.dart_workforce_observation (${fieldList})
      select ${fieldList} from workforce_stage on conflict do nothing`;
    const linked = await tx`update cd_company_research.dart_workforce_observation o set company_id=s.company_id
      from workforce_stage s where o.company_id is null and s.company_id is not null
      and o.corporation_code=s.corporation_code and o.receipt_number=s.receipt_number
      and o.observed_on=s.observed_on and o.source_kind=s.source_kind`;
    // Backfill missing details and record the dataset that supplied them.
    const enriched = await tx`update cd_company_research.dart_workforce_observation o set
      executive_registered_count=coalesce(o.executive_registered_count,s.executive_registered_count),
      executive_unregistered_roster_count=coalesce(o.executive_unregistered_roster_count,s.executive_unregistered_roster_count),
      employee_unregistered_executive_coverage=coalesce(nullif(o.employee_unregistered_executive_coverage,'unspecified'),
        s.employee_unregistered_executive_coverage,o.employee_unregistered_executive_coverage),
      source_dataset_sha256=s.source_dataset_sha256, retrieved_at=s.retrieved_at
      from workforce_stage s where o.corporation_code=s.corporation_code and o.receipt_number=s.receipt_number
        and o.observed_on=s.observed_on and o.source_kind=s.source_kind and (
          (o.executive_registered_count is null and s.executive_registered_count is not null)
          or (o.executive_unregistered_roster_count is null and s.executive_unregistered_roster_count is not null)
          or (o.employee_unregistered_executive_coverage='unspecified'
            and s.employee_unregistered_executive_coverage <> 'unspecified')
        )`;
    return { inserted: inserted.count, linksAdded: linked.count, enriched: enriched.count };
  });
}

const [directory, rosterFile, mode] = process.argv.slice(2);
if (!directory || !rosterFile || (mode && mode !== "--write")) {
  throw new Error("Usage: bun scripts/import-dart-workforce.mjs DIRECTORY CORP_CODES_JSON [--write]");
}
const rows = await load(directory, rosterFile);
const data = Object.groupBy(rows, row => row.source_kind);
console.log(JSON.stringify(Object.fromEntries(Object.entries(data).map(([kind, values]) =>
  [kind, { observations: values.length, issuers: new Set(values.map(row => row.corporation_code)).size }]))));
if (mode === "--write") {
  const connection = getPostgresConnection(process.env);
  const options = { max: 1, connect_timeout: 10 };
  const db = "url" in connection ? postgres(connection.url, options) : postgres({ ...connection, ...options });
  try {
    console.log(JSON.stringify(await save(db, rows)));
  } catch (error) {
    console.error("DART workforce transaction rolled back.", error.code ?? error.message);
    process.exitCode = 1;
  } finally {
    await db.end({ timeout: 5 });
  }
}
