import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";

const profileColumns = [
  "source", "source_entity_id", "as_of", "company_id", "security_id", "source_ref",
  "legal_name", "english_name", "stock_name", "stock_code", "market", "isin",
  "chief_executive", "corporation_class", "corporate_registration_number",
  "business_registration_number", "address", "homepage", "ir_homepage",
  "phone", "fax", "industry_code", "industry_name", "established_on", "listed_on",
  "fiscal_closing_month", "observed_at", "evidence",
];
const industryColumns = [
  "source", "source_entity_id", "subject_kind", "as_of", "company_id", "security_id",
  "scheme", "edition", "classification_level", "code", "name", "valid_from", "valid_to",
  "source_ref", "observed_at", "evidence",
];
const profileKey = ["source", "source_entity_id", "as_of"];
const industryKey = [
  "source", "source_entity_id", "subject_kind", "as_of", "scheme", "edition", "classification_level",
];
const codebookColumns = [
  "scheme", "edition", "classification_level", "code", "name", "parent_level", "parent_code",
  "effective_from", "source_ref",
];
const codebookKey = ["scheme", "edition", "classification_level", "code"];
const textIdentifiers = ["code", "parent_code", "company_id", "security_id", "stock_code", "isin",
  "corporate_registration_number", "business_registration_number", "industry_code"];

function validateRows(rows, columns, key, { officialGics = false } = {}) {
  if (!Array.isArray(rows)) throw new Error("Expected an input array.");
  const allowed = new Set(columns);
  const byKey = new Map();
  for (const row of rows) {
    if (!row || Object.keys(row).some(column => !allowed.has(column))) throw new Error("Unknown input column.");
    if (row.scheme?.toUpperCase() === "GICS" && !officialGics) throw new Error("GICS requires the official KRX source files.");
    if (key.some(column => typeof row[column] !== "string" || !row[column].trim())) {
      throw new Error("Missing text in observation key.");
    }
    if (textIdentifiers.some(column => row[column] != null && typeof row[column] !== "string")) {
      throw new Error("Codes and identifiers must be strings.");
    }
    if (typeof row.source_ref !== "string" || /[?&](?:crtfc_key|api_key|token|password)=/i.test(row.source_ref)) {
      throw new Error("Missing source reference or credential in source reference.");
    }
    const normalized = Object.fromEntries(columns.map(column => [column, row[column] ?? (column === "evidence" ? {} : null)]));
    const identity = JSON.stringify(key.map(column => normalized[column]));
    const existing = byKey.get(identity);
    if (existing && JSON.stringify(existing) !== JSON.stringify(normalized)) {
      throw new Error("Conflicting rows for the same source observation.");
    }
    byKey.set(identity, normalized);
  }
  return [...byKey.values()];
}

async function upsert(tx, table, columns, key, rows) {
  if (!rows.length) return 0;
  const target = tx(`cd_company_research.${table}`);
  const mutable = columns.filter(column => !key.includes(column));
  const assignments = mutable.map(column => tx`${tx(column)} = excluded.${tx(column)}`);
  const current = mutable.map(column => tx`target.${tx(column)}`);
  const incoming = mutable.map(column => tx`excluded.${tx(column)}`);
  const list = parts => parts.reduce((left, right) => left ? tx`${left}, ${right}` : right, null);
  const result = await tx`
    insert into ${target} as target (${list(columns.map(column => tx(column)))})
    select ${list(columns.map(column => tx(column)))}
    from jsonb_populate_recordset(null::${target}, ${tx.json(rows)})
    on conflict (${list(key.map(column => tx(column)))}) do update
    set ${list(assignments)}
    where (${list(current)}) is distinct from (${list(incoming)})
  `;
  return result.count;
}

async function validateCompanyLinks(tx, rows) {
  const links = rows.filter(row => row.company_id || row.security_id);
  if (!links.length) return;
  const securityIds = [...new Set(links.map(row => row.security_id).filter(Boolean))];
  if (securityIds.length) {
    await tx`
      select security_id from public.security
      where security_id in ${tx(securityIds)} order by security_id for share
    `;
  }
  const [{ invalid }] = await tx`
    select count(*)::int as invalid
    from jsonb_to_recordset(${tx.json(links)}) as r(company_id text, security_id text)
    left join public.company c on c.company_id = r.company_id
    left join public.security s on s.security_id = r.security_id
    where (r.company_id is not null and c.company_id is null)
       or (r.security_id is not null and s.security_id is null)
       or (r.company_id is not null and r.security_id is not null and s.company_id is distinct from r.company_id)
  `;
  if (invalid) throw new Error("Input has invalid or inconsistent CD links.");
}

async function projectPublicProfile(tx, profiles) {
  // Only confirmed active listings can supply the three company overview fields below.
  const confirmed = profiles.filter(row => row.company_id && row.security_id
    && ["DART_COMPANY", "DART_XLSX"].includes(row.source) && row.evidence.mapping === "confirmed_active_roster"
    && !row.evidence.reviewed_security_type && !row.evidence.reviewed_name_change);
  if (!confirmed.length) return 0;
  const ids = [...new Set(confirmed.map(row => row.company_id))];
  const update = await tx`
    with source as (
      select distinct on (r.company_id, r.source) r.*
      from cd_company_research.company_profile_observation r
      join public.security s on s.security_id = r.security_id and s.company_id = r.company_id
        and s.exchange = r.market and s.ticker = r.stock_code
      join public.result_publication p on p.publication_key = 'company_marketcap/krx-all'
      where r.company_id in ${tx(ids)} and r.source in ('DART_COMPANY', 'DART_XLSX')
        and r.evidence->>'mapping' = 'confirmed_active_roster'
        and not (r.evidence ? 'reviewed_security_type')
        and not (r.evidence ? 'reviewed_name_change')
        and exists (
        select 1 from public.security_listing_period l
        where l.security_id = s.security_id and l.delisting_date is null
          and l.listing_date <= (p.as_of at time zone 'Asia/Seoul')::date
      )
      order by r.company_id, r.source, r.as_of desc, r.observed_at desc nulls last, r.source_entity_id
    ), eligible_homepages as (
      select company_id, source, established_on, industry_name, case
        when homepage ~* '^https?://[a-z0-9.-]+[.][a-z]{2,}([:/?#]|$)' and homepage !~ '[[:space:]@]' then homepage
        when homepage ~* '^[a-z0-9.-]+[.][a-z]{2,}([:/?#]|$)' and homepage !~ '[[:space:]@]' then 'https://' || homepage
      end as homepage from source
    ), candidate as (
      select company_id,
        max(established_on) filter (where source = 'DART_COMPANY') as dart_established_on,
        max(established_on) filter (where source = 'DART_XLSX') as xlsx_established_on,
        max(homepage) filter (where source = 'DART_COMPANY') as dart_homepage,
        max(homepage) filter (where source = 'DART_XLSX') as xlsx_homepage,
        max(industry_name) filter (where source = 'DART_COMPANY') as dart_industry,
        max(industry_name) filter (where source = 'DART_XLSX') as xlsx_industry
      from eligible_homepages group by company_id
    ), merged as (
      select c.company_id,
        case when c.established_date is null or c.established_date = r.xlsx_established_on::timestamp
          then coalesce(r.dart_established_on::timestamp, r.xlsx_established_on::timestamp, c.established_date)
          else c.established_date end as established_date,
        case when nullif(btrim(c.homepage), '') is null or c.homepage = r.xlsx_homepage
          then coalesce(r.dart_homepage, r.xlsx_homepage, c.homepage) else c.homepage end as homepage,
        case when nullif(btrim(c.industry), '') is null or c.industry = r.dart_industry
          then coalesce(r.xlsx_industry, r.dart_industry, c.industry) else c.industry end as industry
      from public.company c join candidate r using (company_id)
    )
    update public.company c
      set established_date = r.established_date, homepage = r.homepage, industry = r.industry
    from merged r where c.company_id = r.company_id
      and (c.established_date, c.homepage, c.industry)
        is distinct from (r.established_date, r.homepage, r.industry)
  `;
  return update.count;
}

async function officialGicsResponses(asOf, directory) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || !directory) throw new Error("GICS requires YYYY-MM-DD and the official source directory.");
  const taxonomy = await readFile(join(directory, "taxonomy.html"), "utf8");
  const classification = taxonomy.match(/<table summary="GICS 산업분류표입니다\.">[\s\S]*?<\/table>/)?.[0];
  if (!classification) throw new Error("GICS official classification table is missing.");
  const source_ref = "https://index.krx.co.kr/contents/MKD/03/0303/03030202/MKD03030202S1.jsp";
  const common = { scheme: "GICS", edition: `KRX:${asOf}`, effective_from: null, source_ref };
  const codebook = [];
  const names = new Map();
  // KRX lists each four-digit industry group under its preceding two-digit sector.
  let sector;
  const links = /gics_ind_grp_cd=(\d{2}|\d{4})'\)">([^<]+)<\/a>/g;
  for (const match of classification.matchAll(links)) {
    const [, code, label] = match;
    const name = label.replaceAll("&amp;", "&");
    if (code.length === 2) {
      sector = code;
      codebook.push({ ...common, classification_level: "sector", code, name, parent_level: null, parent_code: null });
    } else {
      if (!sector || names.has(code)) throw new Error("GICS industry group has no unique official parent sector.");
      names.set(code, name);
      codebook.push({ ...common, classification_level: "industry_group", code, name,
        parent_level: "sector", parent_code: sector });
    }
  }
  const files = (await readdir(directory)).filter(file => /^\d{4}-(STK|KSQ)\.json$/.test(file));
  if (!names.size || !files.length) throw new Error("GICS official taxonomy or response files are missing.");
  const responses = await Promise.all(files.map(async file => {
    const [group, section] = file.slice(0, -5).split("-");
    const path = join(directory, file);
    const [payload, metadata] = await Promise.all([readFile(path), stat(path)]);
    const securities = JSON.parse(payload.toString("utf8")).block1;
    if (!names.get(group) || !Array.isArray(securities)) {
      throw new Error("GICS source response does not match the published contract.");
    }
    return {
      market: section === "STK" ? "KOSPI" : "KOSDAQ", group, groupName: names.get(group),
      asOf, observedAt: metadata.mtime.toISOString(), payload, securities,
      sourceRef: "https://index.krx.co.kr/contents/MKD/03/0303/03030204/MKD03030204.jsp?gics_ind_grp_cd=" + group,
    };
  }));
  return { responses, codebook };
}

async function gicsIndustryRows(tx, { responses, codebook }) {
  const taxonomy = new Map(codebook.map(item => [item.code, item]));
  const securities = responses.flatMap(response => response.securities.map(row => ({ row, response })));
  const keys = securities.map(({ row, response }) => ({
    stock_code: row.isu_cd, market: response.market, as_of: response.asOf,
  }));
  const securityKey = ({ stock_code, market }) => `${market}.${stock_code}`;
  if (keys.some(({ stock_code }) => typeof stock_code !== "string" || !/^[0-9A-Z]{6}$/.test(stock_code))
    || new Set(keys.map(securityKey)).size !== keys.length) {
    throw new Error("The official GICS snapshot contains ambiguous security codes.");
  }
  const listed = await tx`
    select source.stock_code, source.market, s.security_id, s.company_id, s.name, s.kor_name,
      (p.as_of at time zone 'Asia/Seoul')::date::text as cd_publication_date
    from jsonb_to_recordset(${tx.json(keys)}) as source(stock_code text, market text, as_of date)
    join public.security s on s.ticker = source.stock_code and s.exchange = source.market
    join public.result_publication p on p.publication_key = 'security_latest/krx-all'
    where exists (
      select 1 from public.security_listing_period l where l.security_id = s.security_id
        and l.listing_date <= (p.as_of at time zone 'Asia/Seoul')::date and l.listing_date <= source.as_of
        and (l.delisting_date is null or l.delisting_date > source.as_of)
    )
    order by s.security_id for share of s
  `;
  const matches = new Map(listed.map(row => [securityKey(row), row]));
  const normalizedName = name => name?.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") ?? "";
  const rows = securities.flatMap(({ row, response }) => {
    const key = securityKey({ stock_code: row.isu_cd, market: response.market });
    const candidate = matches.get(key);
    const name = normalizedName(row.isu_abbr);
    if (!name) throw new Error("The official GICS snapshot does not name a security.");
    // Keep the source classification even when the CD listing name cannot confirm a link.
    const linked = candidate && [candidate.name, candidate.kor_name].some(value => normalizedName(value) === name);
    const group = taxonomy.get(response.group);
    const sector = taxonomy.get(group?.parent_code);
    if (!group || !sector) throw new Error("The official GICS snapshot does not define both classification levels.");
    return [sector, group].map(classification => ({
      source: "KRX_GICS", subject_kind: "security", source_entity_id: key, as_of: response.asOf,
      source_ref: response.sourceRef, observed_at: response.observedAt, scheme: "GICS", edition: classification.edition,
      classification_level: classification.classification_level, code: classification.code, name: classification.name,
      company_id: linked ? candidate.company_id : null, security_id: linked ? candidate.security_id : null,
      evidence: {
        stock_code: row.isu_cd, stock_name: row.isu_abbr, market: response.market,
        taxonomy_source_ref: classification.source_ref, source_industry_group: response.group,
        mapping: linked ? "confirmed_active_roster" : "unlinked",
        ...(linked ? { cd_publication_date: candidate.cd_publication_date } : {}),
      },
    }));
  });
  return validateRows(rows, industryColumns, industryKey, { officialGics: true });
}

async function archiveGics(tx, responses) {
  let writes = 0;
  for (const row of responses) {
    const result = await tx`
      insert into cd_company_research.gics_source_response (
        market, industry_group, industry_group_name, as_of, observed_at, source_ref, payload
      ) values (${row.market},${row.group},${row.groupName},${row.asOf},${row.observedAt},${row.sourceRef},${row.payload})
      on conflict do nothing
    `;
    writes += result.count;
    if (!result.count) {
      const existing = await tx`
        select 1 from cd_company_research.gics_source_response
        where market = ${row.market} and industry_group = ${row.group} and industry_group_name = ${row.groupName}
          and as_of = ${row.asOf} and observed_at = ${row.observedAt} and source_ref = ${row.sourceRef}
          and payload = ${row.payload}
      `;
      if (!existing.length) throw new Error("GICS source response differs at the original observation key.");
    }
  }
  return writes;
}

const args = process.argv.slice(2);
const gics = args[0] === "--gics-directory" ? await officialGicsResponses(args[1], args[2]) : null;
const inputPaths = gics ? args.slice(3) : args;
if (!inputPaths.length && !gics) throw new Error("Provide a reviewed company research input.");
const inputs = await Promise.all(inputPaths.map(async path => JSON.parse(await readFile(path, "utf8"))));
const profiles = validateRows(inputs.flatMap(input => input.profiles ?? []), profileColumns, profileKey);
const industries = validateRows(inputs.flatMap(input => input.industries ?? []), industryColumns, industryKey);
const codebook = validateRows(inputs.flatMap(input => input.codebook ?? []), codebookColumns, codebookKey);
if (!profiles.length && !industries.length && !gics && !codebook.length) {
  throw new Error("No company observations, industry observations or industry code definitions.");
}

const env = process.env;
const options = { max: 1, connect_timeout: 10, onnotice: () => {} };
const db = env.DATABASE_URL ? postgres(env.DATABASE_URL, options) : postgres({
  ...options, host: env.POSTGRES_HOST, port: env.POSTGRES_PORT, username: env.POSTGRES_USER,
  password: env.POSTGRES_PASSWORD, database: env.POSTGRES_DB,
});

try {
  const result = await db.begin(async tx => {
    const [{ db: database }] = await tx`select current_database() as db`;
    if (database !== "dcd") throw new Error("Company research import is configured for development DCD.");
    await tx`select pg_advisory_xact_lock(hashtext('cd_company_research_import'))`;
    await validateCompanyLinks(tx, [...profiles, ...industries]);
    const gicsRows = gics ? await gicsIndustryRows(tx, gics) : [];
    const codebookRows = [...codebook, ...(gics?.codebook ?? [])];
    return {
      profiles: profiles.length,
      industries: industries.length + gicsRows.length,
      profileChanges: await upsert(tx, "company_profile_observation", profileColumns, profileKey, profiles),
      industryChanges: await upsert(tx, "industry_observation", industryColumns, industryKey, [...industries, ...gicsRows]),
      companyChanges: await projectPublicProfile(tx, profiles),
      codebookRows: codebookRows.length,
      codebookChanges: await upsert(tx, "industry_classification_code", codebookColumns, codebookKey, codebookRows),
      gicsIndustryRows: gicsRows.length,
      gicsSourceResponses: gics?.responses.length ?? 0,
      gicsSourceChanges: await archiveGics(tx, gics?.responses ?? []),
    };
  });
  console.log(JSON.stringify(result));
} catch (error) {
  console.error("Company research import rolled back.", error.code ?? error.message);
  process.exitCode = 1;
} finally {
  await db.end({ timeout: 5 });
}
