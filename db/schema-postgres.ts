import {
  pgTable,
  date,
  serial,
  text,
  integer,
  doublePrecision,
  index,
  timestamp,
  bigint,
  primaryKey,
  uniqueIndex,
  varchar,
  pgEnum,
  pgSchema,
  jsonb,
  check,
  customType,
  numeric,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

// =========================================================
// Enums
// =========================================================

export const metricTypeEnum = pgEnum("metric_type", [
  "marketcap",
  "bps",
  "per",
  "pbr",
  "eps",
  "div",
  "dps",
]);

export type MetricType = (typeof metricTypeEnum.enumValues)[number];

export const sourceFieldStateEnum = pgEnum("source_field_state", [
  "provided", "source_missing", "unsupported",
]);
export const resultFieldStateEnum = pgEnum("result_field_state", [
  "provided", "source_missing", "unsupported", "row_missing", "unexplained_missing", "no_observation",
]);
export const rankingStateEnum = pgEnum("ranking_state", ["included", "excluded"]);
export const marketcapCompletenessEnum = pgEnum("marketcap_completeness", [
  "complete", "missing_input", "insufficient_evidence",
]);
export const resultKindEnum = pgEnum("result_kind", [
  "security_latest", "company_marketcap", "security_rank",
]);

export type SourceFieldState = (typeof sourceFieldStateEnum.enumValues)[number];
export type ResultFieldState = (typeof resultFieldStateEnum.enumValues)[number];
export type RankingState = (typeof rankingStateEnum.enumValues)[number];
export type ResultKind = (typeof resultKindEnum.enumValues)[number];

const dailyCheck = (name: string, column: AnyPgColumn) => check(name,
  sql`${column} IS NULL OR (isfinite(${column}) AND (${column} AT TIME ZONE 'Asia/Seoul')::time = time '00:00:00')`);
const nonemptyCheck = (name: string, column: AnyPgColumn) => check(name,
  sql`${column} IS NULL OR length(btrim(${column})) > 0`);
const finiteCheck = (name: string, column: AnyPgColumn) => check(name,
  sql`${column} IS NULL OR (${column} > '-Infinity'::double precision AND ${column} < 'Infinity'::double precision)`);
const nonnegativeCheck = (name: string, column: AnyPgColumn) => check(name,
  sql`${column} IS NULL OR ${column} >= 0`);
const adjustedBarCheck = (name: string, open: AnyPgColumn, high: AnyPgColumn, low: AnyPgColumn, close: AnyPgColumn) => check(name,
  sql.join([open, high, low, close].map(column => sql`(${column} >= 0 AND ${column} < 'Infinity'::double precision)`), sql` AND `));
const metadataCheck = (name: string, key: AnyPgColumn, revision: AnyPgColumn, calculation: AnyPgColumn) => check(name,
  sql`(${key} IS NULL AND ${revision} IS NULL AND ${calculation} IS NULL) OR
    (${key} IS NOT NULL AND length(btrim(${key})) > 0 AND ${revision} IS NOT NULL AND ${revision} > 0 AND ${calculation} IS NOT NULL)`);
const rawStateCheck = (name: string, value: AnyPgColumn, state: AnyPgColumn) => check(name,
  sql`(${state} = 'provided') = (${value} IS NOT NULL)`);
const latestMetricCheck = (name: string, value: AnyPgColumn, observedAt: AnyPgColumn,
  state: AnyPgColumn, source: AnyPgColumn, last: AnyPgColumn, lastDate: AnyPgColumn, lastSource: AnyPgColumn) => check(name,
  sql`(
    (${state} = 'no_observation' AND ${value} IS NULL AND ${observedAt} IS NULL AND ${source} IS NULL
      AND ${last} IS NULL AND ${lastDate} IS NULL AND ${lastSource} IS NULL)
    OR (${state} = 'provided' AND ${value} IS NOT NULL AND ${observedAt} IS NOT NULL
      AND ${source} IS NOT NULL AND length(btrim(${source})) > 0
      AND ${last} IS NOT NULL AND ${lastDate} IS NOT NULL AND ${lastSource} IS NOT NULL
      AND ${value} = ${last} AND ${observedAt} = ${lastDate} AND ${source} = ${lastSource})
    OR (${state} IN ('source_missing','unsupported','row_missing','unexplained_missing')
      AND ${value} IS NULL AND ${observedAt} IS NOT NULL AND ${source} IS NOT NULL AND length(btrim(${source})) > 0
      AND ((${last} IS NULL AND ${lastDate} IS NULL AND ${lastSource} IS NULL)
        OR (${last} IS NOT NULL AND ${lastDate} IS NOT NULL AND ${lastSource} IS NOT NULL
          AND length(btrim(${lastSource})) > 0 AND ${lastDate} < ${observedAt})))
  )`);

// The single header represents the currently published result. Execution history belongs to tem.
export const resultPublication = pgTable("result_publication", {
  publicationKey: text("publication_key").primaryKey(),
  resultKind: resultKindEnum("result_kind").notNull(),
  scopeKey: text("scope_key").notNull(),
  metricType: metricTypeEnum("metric_type"),
  asOf: timestamp("as_of", { mode: "date", withTimezone: true }).notNull(),
  revision: bigint("revision", { mode: "bigint" }).notNull(),
  calculationId: uuid("calculation_id").notNull(),
  rowCount: integer("row_count").notNull(),
  includedCount: integer("included_count"),
  inputRef: text("input_ref").notNull(),
  ruleRef: text("rule_ref").notNull(),
  publishedAt: timestamp("published_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  dailyCheck("result_publication_daily_check", table.asOf),
  nonemptyCheck("result_publication_scope_check", table.scopeKey),
  nonemptyCheck("result_publication_input_ref_check", table.inputRef),
  nonemptyCheck("result_publication_rule_ref_check", table.ruleRef),
  check("result_publication_revision_check", sql`${table.revision} > 0`),
  check("result_publication_counts_check", sql`${table.rowCount} >= 0 AND
    ((${table.resultKind} = 'security_latest' AND ${table.includedCount} IS NULL)
    OR (${table.resultKind} IN ('company_marketcap','security_rank') AND ${table.includedCount} IS NOT NULL
      AND ${table.includedCount} >= 0 AND ${table.includedCount} <= ${table.rowCount}))`),
  check("result_publication_kind_metric_check", sql`(${table.resultKind} = 'security_rank') = (${table.metricType} IS NOT NULL)`),
  check("result_publication_key_check", sql`${table.publicationKey} = ${table.resultKind}::text || '/' || ${table.scopeKey} ||
    CASE WHEN ${table.metricType} IS NULL THEN '' ELSE '/' || ${table.metricType}::text END`),
  check("result_publication_published_at_check", sql`isfinite(${table.publishedAt})`),
]);

// =========================================================
// Table Definitions
// =========================================================

export const company = pgTable(
  "company",
  {
    companyId: text("company_id").primaryKey(),
    name: text("name").notNull(),
    korName: text("kor_name").notNull(),
    Address: text("address"),
    korAddress: text("kor_address"),
    country: text("country"),
    type: text("type"),
    tel: text("tel"),
    fax: text("fax"),
    postalCode: text("postal_code"),
    homepage: text("homepage"),
    employees: integer("employees"),
    industry: text("industry"),
    establishedDate: timestamp("established_date", { mode: "date" }),
    marketcap: numeric("marketcap"),
    marketcapRank: integer("marketcap_rank"),
    marketcapPriorRank: integer("marketcap_prior_rank"),
    marketcapDate: timestamp("marketcap_date", { mode: "date", withTimezone: true }),
    marketcapCompleteness: marketcapCompletenessEnum("marketcap_completeness"),
    rankingState: rankingStateEnum("ranking_state"),
    exclusionReason: text("exclusion_reason"),
    resultSourceRef: text("result_source_ref"),
    publicationKey: text("publication_key").references(() => resultPublication.publicationKey),
    resultRevision: bigint("result_revision", { mode: "bigint" }),
    calculationId: uuid("calculation_id"),
    logo: text("logo"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    metadataCheck("company_result_metadata_check", table.publicationKey, table.resultRevision, table.calculationId),
    check("company_publication_kind_check", sql`${table.publicationKey} IS NULL
      OR split_part(${table.publicationKey}, '/', 1) = 'company_marketcap'`),
    dailyCheck("company_marketcap_daily_check", table.marketcapDate),
    check("company_marketcap_numeric_check", sql`${table.marketcap} IS NULL OR
      (${table.marketcap} >= 0 AND ${table.marketcap} < 'Infinity'::numeric AND ${table.marketcap} = trunc(${table.marketcap}))`),
    check("company_result_state_check", sql`
      (${table.publicationKey} IS NULL AND ${table.marketcap} IS NULL AND ${table.marketcapDate} IS NULL
        AND ${table.marketcapCompleteness} IS NULL AND ${table.rankingState} IS NULL AND ${table.marketcapRank} IS NULL
        AND ${table.marketcapPriorRank} IS NULL AND ${table.exclusionReason} IS NULL AND ${table.resultSourceRef} IS NULL)
      OR (${table.publicationKey} IS NOT NULL AND ${table.marketcapCompleteness} IS NOT NULL AND ${table.marketcapDate} IS NOT NULL
        AND ${table.rankingState} IS NOT NULL AND ${table.resultSourceRef} IS NOT NULL AND length(btrim(${table.resultSourceRef})) > 0
        AND ((${table.marketcapCompleteness} = 'complete') = (${table.marketcap} IS NOT NULL))
        AND ((${table.rankingState} = 'included' AND ${table.marketcap} IS NOT NULL AND ${table.marketcapRank} IS NOT NULL AND ${table.marketcapRank} > 0 AND ${table.exclusionReason} IS NULL)
          OR (${table.rankingState} = 'excluded' AND ${table.marketcapRank} IS NULL AND ${table.exclusionReason} IS NOT NULL AND length(btrim(${table.exclusionReason})) > 0)))`),
    check("company_prior_rank_check", sql`${table.marketcapPriorRank} IS NULL OR ${table.marketcapPriorRank} > 0`),
    index("company_publication_idx").on(table.publicationKey),
    index("company_name_idx").on(table.name),
    index("company_kor_name_idx").on(table.korName),
    index("company_country_idx").on(table.country),
    index("company_type_idx").on(table.type),
    index("company_created_at_idx").on(table.createdAt),
    index("idx_company_marketcap_listed")
      .on(sql`${table.marketcap} DESC NULLS LAST`)
      .where(sql`${table.type} = '상장법인'`),
  ]
);

export const pension = pgTable(
  "pension",
  {
    id: serial("id").primaryKey(),
    dataCreatedYm: timestamp("data_created_ym", { mode: "date" }).notNull(), // 자료생성년월
    companyId: varchar("company_id", { length: 20 }).references(
      () => company.companyId
    ),
    companyName: varchar("company_name", { length: 100 }).notNull(), // 실제 최대: 93자 → 100자로 여유
    businessRegNum: varchar("business_reg_num", { length: 10 }), // 실제 최대: 6자 → 10자로 여유
    joinStatus: varchar("join_status", { length: 5 }), // 실제 최대: 1자 → 5자로 여유
    zipCode: varchar("zip_code", { length: 10 }), // 실제 최대: 7자 → 10자로 여유
    lotNumberAddress: varchar("lot_number_address", { length: 50 }), // 실제 최대: 22자 → 50자로 여유
    roadNameAddress: varchar("road_name_address", { length: 50 }), // 실제 최대: 29자 → 50자로 여유
    legalDongAddrCode: varchar("legal_dong_addr_code", { length: 15 }), // 추정 10자 → 15자
    adminDongAddrCode: varchar("admin_dong_addr_code", { length: 15 }), // 추정 10자 → 15자
    addrSidoCode: varchar("addr_sido_code", { length: 5 }), // 추정 2자 → 5자
    addrSigunguCode: varchar("addr_sigungu_code", { length: 5 }), // 추정 3자 → 5자
    addrEmdongCode: varchar("addr_emdong_code", { length: 5 }), // 추정 3자 → 5자
    workplaceType: varchar("workplace_type", { length: 5 }), // 실제 최대: 1자 → 5자로 여유
    industryCode: varchar("industry_code", { length: 10 }), // 실제 최대: 6자 → 10자로 여유
    industryName: varchar("industry_name", { length: 50 }), // 실제 최대: 33자 → 50자로 여유
    appliedAt: timestamp("applied_at", { mode: "date" }), // 적용일자
    reRegisteredAt: timestamp("re_registered_at", { mode: "date" }), // 재등록일자
    withdrawnAt: timestamp("withdrawn_at", { mode: "date" }), // 탈퇴일자
    subscriberCount: integer("subscriber_count"), // 가입자수
    monthlyNoticeAmount: bigint("monthly_notice_amount", { mode: "number" }), // 당월고지금액
    newSubscribers: integer("new_subscribers"), // 신규취득자수
    lostSubscribers: integer("lost_subscribers"), // 상실가입자수
    avgFee: integer("avg_fee"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  () => [
    // 🔥 최적화된 인덱스 구성 (기존보다 줄임)
    // index("pension_opt_date_idx").on(table.dataCreatedYm),
    // index("pension_opt_company_name_idx").on(table.companyName),
    // index("pension_opt_industry_code_idx").on(table.industryCode),
    // index("pension_opt_zip_code_idx").on(table.zipCode),
    // 🔥 핵심 복합 인덱스만 유지
    // index("pension_opt_region_industry_idx").on(table.addrSidoCode, table.addrSigunguCode, table.industryCode),
    // 🔥 중복 방지를 위한 유니크 인덱스
    // uniqueIndex("pension_opt_unique_business_month").on(
    //   table.dataCreatedYm,
    //   table.companyName,
    //   table.zipCode,
    //   table.subscriberCount,
    //   table.monthlyNoticeAmount
    // ),
  ]
);

export const security = pgTable(
  "security",
  {
    securityId: text("security_id").primaryKey(),
    companyId: text("company_id").references(() => company.companyId),
    ticker: text("ticker").notNull(),
    name: text("name").notNull(),
    korName: text("kor_name").notNull(),
    listingDate: timestamp("listing_date", { mode: "date", withTimezone: true }),
    delistingDate: timestamp("delisting_date", { mode: "date", withTimezone: true }),
    type: text("type"),
    exchange: text("exchange").notNull(),
    country: text("country"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
    price: doublePrecision("price"),
    priceDate: timestamp("price_date", { mode: "date", withTimezone: true }),
    shares: bigint("shares", { mode: "bigint" }),
    sharesDate: timestamp("shares_date", { mode: "date", withTimezone: true }),
    marketcap: bigint("marketcap", { mode: "bigint" }),
    marketcapDate: timestamp("marketcap_date", { mode: "date", withTimezone: true }),
    bps: doublePrecision("bps"),
    bpsDate: timestamp("bps_date", { mode: "date", withTimezone: true }),
    per: doublePrecision("per"),
    perDate: timestamp("per_date", { mode: "date", withTimezone: true }),
    pbr: doublePrecision("pbr"),
    pbrDate: timestamp("pbr_date", { mode: "date", withTimezone: true }),
    eps: doublePrecision("eps"),
    epsDate: timestamp("eps_date", { mode: "date", withTimezone: true }),
    div: doublePrecision("div"),
    divDate: timestamp("div_date", { mode: "date", withTimezone: true }),
    dps: doublePrecision("dps"),
    dpsDate: timestamp("dps_date", { mode: "date", withTimezone: true }),
    priceState: resultFieldStateEnum("price_state").default("no_observation").notNull(),
    priceSourceRef: text("price_source_ref"),
    priceLastProvided: doublePrecision("price_last_provided"),
    priceLastProvidedDate: timestamp("price_last_provided_date", { mode: "date", withTimezone: true }),
    priceLastProvidedSourceRef: text("price_last_provided_source_ref"),
    sharesState: resultFieldStateEnum("shares_state").default("no_observation").notNull(),
    sharesSourceRef: text("shares_source_ref"),
    sharesLastProvided: bigint("shares_last_provided", { mode: "bigint" }),
    sharesLastProvidedDate: timestamp("shares_last_provided_date", { mode: "date", withTimezone: true }),
    sharesLastProvidedSourceRef: text("shares_last_provided_source_ref"),
    marketcapState: resultFieldStateEnum("marketcap_state").default("no_observation").notNull(),
    marketcapSourceRef: text("marketcap_source_ref"),
    marketcapLastProvided: bigint("marketcap_last_provided", { mode: "bigint" }),
    marketcapLastProvidedDate: timestamp("marketcap_last_provided_date", { mode: "date", withTimezone: true }),
    marketcapLastProvidedSourceRef: text("marketcap_last_provided_source_ref"),
    bpsState: resultFieldStateEnum("bps_state").default("no_observation").notNull(),
    bpsSourceRef: text("bps_source_ref"),
    bpsLastProvided: doublePrecision("bps_last_provided"),
    bpsLastProvidedDate: timestamp("bps_last_provided_date", { mode: "date", withTimezone: true }),
    bpsLastProvidedSourceRef: text("bps_last_provided_source_ref"),
    perState: resultFieldStateEnum("per_state").default("no_observation").notNull(),
    perSourceRef: text("per_source_ref"),
    perLastProvided: doublePrecision("per_last_provided"),
    perLastProvidedDate: timestamp("per_last_provided_date", { mode: "date", withTimezone: true }),
    perLastProvidedSourceRef: text("per_last_provided_source_ref"),
    pbrState: resultFieldStateEnum("pbr_state").default("no_observation").notNull(),
    pbrSourceRef: text("pbr_source_ref"),
    pbrLastProvided: doublePrecision("pbr_last_provided"),
    pbrLastProvidedDate: timestamp("pbr_last_provided_date", { mode: "date", withTimezone: true }),
    pbrLastProvidedSourceRef: text("pbr_last_provided_source_ref"),
    epsState: resultFieldStateEnum("eps_state").default("no_observation").notNull(),
    epsSourceRef: text("eps_source_ref"),
    epsLastProvided: doublePrecision("eps_last_provided"),
    epsLastProvidedDate: timestamp("eps_last_provided_date", { mode: "date", withTimezone: true }),
    epsLastProvidedSourceRef: text("eps_last_provided_source_ref"),
    divState: resultFieldStateEnum("div_state").default("no_observation").notNull(),
    divSourceRef: text("div_source_ref"),
    divLastProvided: doublePrecision("div_last_provided"),
    divLastProvidedDate: timestamp("div_last_provided_date", { mode: "date", withTimezone: true }),
    divLastProvidedSourceRef: text("div_last_provided_source_ref"),
    dpsState: resultFieldStateEnum("dps_state").default("no_observation").notNull(),
    dpsSourceRef: text("dps_source_ref"),
    dpsLastProvided: doublePrecision("dps_last_provided"),
    dpsLastProvidedDate: timestamp("dps_last_provided_date", { mode: "date", withTimezone: true }),
    dpsLastProvidedSourceRef: text("dps_last_provided_source_ref"),
    publicationKey: text("publication_key").references(() => resultPublication.publicationKey),
    resultRevision: bigint("result_revision", { mode: "bigint" }),
    calculationId: uuid("calculation_id"),
  },
  (table) => [
    metadataCheck("security_result_metadata_check", table.publicationKey, table.resultRevision, table.calculationId),
    check("security_publication_kind_check", sql`${table.publicationKey} IS NULL
      OR split_part(${table.publicationKey}, '/', 1) = 'security_latest'`),
    check("security_unpublished_check", sql`${table.publicationKey} IS NOT NULL OR (${table.priceState} = 'no_observation' AND ${table.sharesState} = 'no_observation' AND ${table.marketcapState} = 'no_observation' AND ${table.bpsState} = 'no_observation' AND ${table.perState} = 'no_observation' AND ${table.pbrState} = 'no_observation' AND ${table.epsState} = 'no_observation' AND ${table.divState} = 'no_observation' AND ${table.dpsState} = 'no_observation')`),
    nonemptyCheck("security_exchange_check", table.exchange),
    nonemptyCheck("security_ticker_check", table.ticker),
    dailyCheck("security_listing_daily_check", table.listingDate),
    dailyCheck("security_delisting_daily_check", table.delistingDate),
    index("security_publication_idx").on(table.publicationKey),
    latestMetricCheck("security_price_result_check", table.price, table.priceDate, table.priceState,
      table.priceSourceRef, table.priceLastProvided, table.priceLastProvidedDate, table.priceLastProvidedSourceRef),
    dailyCheck("security_price_daily_check", table.priceDate),
    dailyCheck("security_price_last_daily_check", table.priceLastProvidedDate),
    finiteCheck("security_price_number_check", table.price),
    finiteCheck("security_price_last_number_check", table.priceLastProvided),
    nonnegativeCheck("security_price_nonnegative_check", table.price),
    nonnegativeCheck("security_price_last_nonnegative_check", table.priceLastProvided),
    latestMetricCheck("security_shares_result_check", table.shares, table.sharesDate, table.sharesState,
      table.sharesSourceRef, table.sharesLastProvided, table.sharesLastProvidedDate, table.sharesLastProvidedSourceRef),
    dailyCheck("security_shares_daily_check", table.sharesDate),
    dailyCheck("security_shares_last_daily_check", table.sharesLastProvidedDate),
    nonnegativeCheck("security_shares_number_check", table.shares),
    nonnegativeCheck("security_shares_last_number_check", table.sharesLastProvided),
    latestMetricCheck("security_marketcap_result_check", table.marketcap, table.marketcapDate, table.marketcapState,
      table.marketcapSourceRef, table.marketcapLastProvided, table.marketcapLastProvidedDate, table.marketcapLastProvidedSourceRef),
    dailyCheck("security_marketcap_daily_check", table.marketcapDate),
    dailyCheck("security_marketcap_last_daily_check", table.marketcapLastProvidedDate),
    nonnegativeCheck("security_marketcap_number_check", table.marketcap),
    nonnegativeCheck("security_marketcap_last_number_check", table.marketcapLastProvided),
    latestMetricCheck("security_bps_result_check", table.bps, table.bpsDate, table.bpsState,
      table.bpsSourceRef, table.bpsLastProvided, table.bpsLastProvidedDate, table.bpsLastProvidedSourceRef),
    dailyCheck("security_bps_daily_check", table.bpsDate),
    dailyCheck("security_bps_last_daily_check", table.bpsLastProvidedDate),
    finiteCheck("security_bps_number_check", table.bps),
    finiteCheck("security_bps_last_number_check", table.bpsLastProvided),
    latestMetricCheck("security_per_result_check", table.per, table.perDate, table.perState,
      table.perSourceRef, table.perLastProvided, table.perLastProvidedDate, table.perLastProvidedSourceRef),
    dailyCheck("security_per_daily_check", table.perDate),
    dailyCheck("security_per_last_daily_check", table.perLastProvidedDate),
    finiteCheck("security_per_number_check", table.per),
    finiteCheck("security_per_last_number_check", table.perLastProvided),
    latestMetricCheck("security_pbr_result_check", table.pbr, table.pbrDate, table.pbrState,
      table.pbrSourceRef, table.pbrLastProvided, table.pbrLastProvidedDate, table.pbrLastProvidedSourceRef),
    dailyCheck("security_pbr_daily_check", table.pbrDate),
    dailyCheck("security_pbr_last_daily_check", table.pbrLastProvidedDate),
    finiteCheck("security_pbr_number_check", table.pbr),
    finiteCheck("security_pbr_last_number_check", table.pbrLastProvided),
    latestMetricCheck("security_eps_result_check", table.eps, table.epsDate, table.epsState,
      table.epsSourceRef, table.epsLastProvided, table.epsLastProvidedDate, table.epsLastProvidedSourceRef),
    dailyCheck("security_eps_daily_check", table.epsDate),
    dailyCheck("security_eps_last_daily_check", table.epsLastProvidedDate),
    finiteCheck("security_eps_number_check", table.eps),
    finiteCheck("security_eps_last_number_check", table.epsLastProvided),
    latestMetricCheck("security_div_result_check", table.div, table.divDate, table.divState,
      table.divSourceRef, table.divLastProvided, table.divLastProvidedDate, table.divLastProvidedSourceRef),
    dailyCheck("security_div_daily_check", table.divDate),
    dailyCheck("security_div_last_daily_check", table.divLastProvidedDate),
    finiteCheck("security_div_number_check", table.div),
    finiteCheck("security_div_last_number_check", table.divLastProvided),
    latestMetricCheck("security_dps_result_check", table.dps, table.dpsDate, table.dpsState,
      table.dpsSourceRef, table.dpsLastProvided, table.dpsLastProvidedDate, table.dpsLastProvidedSourceRef),
    dailyCheck("security_dps_daily_check", table.dpsDate),
    dailyCheck("security_dps_last_daily_check", table.dpsLastProvidedDate),
    finiteCheck("security_dps_number_check", table.dps),
    finiteCheck("security_dps_last_number_check", table.dpsLastProvided),
    index("security_company_id_idx").on(table.companyId),
    index("security_ticker_idx").on(table.ticker),
    uniqueIndex("security_ticker_unique").on(table.ticker),
    index("security_name_idx").on(table.name),
    index("security_kor_name_idx").on(table.korName), // Added new index
    index("security_exchange_idx").on(table.exchange),
    index("security_created_at_idx").on(table.createdAt),
    index("security_exchange_security_id_idx")
      .on(table.exchange, table.securityId)
      .where(sql`${table.delistingDate} IS NULL`),
    index("security_exchange_ticker_idx").on(table.exchange, table.ticker),
    index("idx_security_marketcap_active")
      .on(sql`${table.marketcap} DESC NULLS LAST`)
      .where(sql`${table.delistingDate} IS NULL`),
  ]
);

export const price = pgTable(
  "price",
  {
    id: serial("id").primaryKey(),
    securityId: text("security_id").references(() => security.securityId),
    date: timestamp("date", { mode: "date", withTimezone: true }).notNull(),
    ticker: text("ticker").notNull(),
    sourceRef: text("source_ref").notNull(),
    name: text("name"),
    korName: text("kor_name"),
    exchange: text("exchange").notNull(),
    open: doublePrecision("open").notNull(),
    high: doublePrecision("high").notNull(),
    low: doublePrecision("low").notNull(),
    close: doublePrecision("close").notNull(),
    advOpen: doublePrecision("adv_open"),
    advHigh: doublePrecision("adv_high"),
    advLow: doublePrecision("adv_low"),
    advClose: doublePrecision("adv_close"),
    advSource: text("adv_source"),
    advObservedAt: timestamp("adv_observed_at", { withTimezone: true, mode: "string" }),
    volume: bigint("volume", { mode: "bigint" }).notNull(),
    fvolume: doublePrecision("fvolume"),
    transaction: bigint("transaction", { mode: "bigint" }),
    rate: doublePrecision("rate"),
    year: integer("year").notNull(),
    month: integer("month").notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    dailyCheck("price_daily_check", table.date),
    nonemptyCheck("price_exchange_check", table.exchange),
    nonemptyCheck("price_ticker_check", table.ticker),
    nonemptyCheck("price_source_ref_check", table.sourceRef),
    uniqueIndex("price_business_key").on(table.date, table.exchange, table.ticker),
    check("price_year_month_check", sql`${table.year} = extract(year FROM ${table.date} AT TIME ZONE 'Asia/Seoul')
      AND ${table.month} = extract(month FROM ${table.date} AT TIME ZONE 'Asia/Seoul')`),
    finiteCheck("price_open_finite_check", table.open),
    nonnegativeCheck("price_open_nonnegative_check", table.open),
    finiteCheck("price_high_finite_check", table.high),
    nonnegativeCheck("price_high_nonnegative_check", table.high),
    finiteCheck("price_low_finite_check", table.low),
    nonnegativeCheck("price_low_nonnegative_check", table.low),
    finiteCheck("price_close_finite_check", table.close),
    nonnegativeCheck("price_close_nonnegative_check", table.close),
    nonnegativeCheck("price_volume_nonnegative_check", table.volume),
    nonnegativeCheck("price_transaction_nonnegative_check", table.transaction),
    adjustedBarCheck("price_adv_ohlc_check", table.advOpen, table.advHigh, table.advLow, table.advClose),
    check("price_adv_observation_check", sql`num_nonnulls(${table.advOpen}, ${table.advHigh}, ${table.advLow},
      ${table.advClose}, ${table.advSource}, ${table.advObservedAt}) IN (0, 6)
      AND (${table.advSource} IS NULL OR length(btrim(${table.advSource})) > 0)
      AND (${table.advObservedAt} IS NULL OR isfinite(${table.advObservedAt}))`),
    finiteCheck("price_rate_finite_check", table.rate),
    finiteCheck("price_fvolume_finite_check", table.fvolume),
    index("price_security_id_idx").on(table.securityId).where(sql`${table.securityId} IS NOT NULL`),
    index("price_date_idx").on(table.date),
    index("price_ticker_idx").on(table.ticker),
    index("price_year_month_idx").on(table.year, table.month),
    index("price_created_at_idx").on(table.createdAt),
    index("price_security_id_date_idx").on(table.securityId, table.date).where(sql`${table.securityId} IS NOT NULL`),
    index("price_exchange_date_idx").on(table.exchange, table.date),
    index("price_ticker_exchange_idx").on(table.ticker, table.exchange),
    index("price_date_exchange_idx").on(table.date, table.exchange), // Renamed from idx_price_date_exchange
  ]
);

/** Adjusted bars as CD first observed them. Rebuilding raw daily rows must preserve recorded versions. */
export const priceAdjustmentHistory = pgTable("price_adjustment_history", {
  date: timestamp("date", { withTimezone: true, mode: "date" }).notNull(),
  exchange: text("exchange").notNull(),
  ticker: text("ticker").notNull(),
  securityId: text("security_id").references(() => security.securityId),
  observedAt: timestamp("observed_at", { withTimezone: true, mode: "string" }).notNull(),
  advOpen: doublePrecision("adv_open").notNull(),
  advHigh: doublePrecision("adv_high").notNull(),
  advLow: doublePrecision("adv_low").notNull(),
  advClose: doublePrecision("adv_close").notNull(),
  advSource: text("adv_source").notNull(),
}, table => [
  primaryKey({ columns: [table.date, table.exchange, table.ticker, table.observedAt] }),
  index("price_adjustment_history_ticker_date_idx").on(table.exchange, table.ticker, table.date, table.observedAt.desc()),
  dailyCheck("price_adjustment_history_date_check", table.date),
  nonemptyCheck("price_adjustment_history_exchange_check", table.exchange),
  nonemptyCheck("price_adjustment_history_ticker_check", table.ticker),
  nonemptyCheck("price_adjustment_history_source_check", table.advSource),
  check("price_adjustment_history_observed_at_check", sql`isfinite(${table.observedAt})`),
  adjustedBarCheck("price_adjustment_history_ohlc_check", table.advOpen, table.advHigh, table.advLow, table.advClose),
]);

export const marketcap = pgTable(
  "marketcap",
  {
    id: serial("id").primaryKey(),
    securityId: text("security_id").references(() => security.securityId),
    date: timestamp("date", { mode: "date", withTimezone: true }).notNull(),
    ticker: text("ticker").notNull(),
    sourceRef: text("source_ref").notNull(),
    name: text("name"),
    korName: text("kor_name"),
    exchange: text("exchange").notNull(),
    marketcap: bigint("marketcap", { mode: "bigint" }).notNull(),
    volume: bigint("volume", { mode: "bigint" }).notNull(),
    transaction: bigint("transaction", { mode: "bigint" }),
    shares: bigint("shares", { mode: "bigint" }).notNull(),
    year: integer("year").notNull(),
    month: integer("month").notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    dailyCheck("marketcap_daily_check", table.date),
    nonemptyCheck("marketcap_exchange_check", table.exchange),
    nonemptyCheck("marketcap_ticker_check", table.ticker),
    nonemptyCheck("marketcap_source_ref_check", table.sourceRef),
    uniqueIndex("marketcap_business_key").on(table.date, table.exchange, table.ticker),
    check("marketcap_year_month_check", sql`${table.year} = extract(year FROM ${table.date} AT TIME ZONE 'Asia/Seoul')
      AND ${table.month} = extract(month FROM ${table.date} AT TIME ZONE 'Asia/Seoul')`),
    nonnegativeCheck("marketcap_volume_nonnegative_check", table.volume),
    nonnegativeCheck("marketcap_transaction_nonnegative_check", table.transaction),
    nonnegativeCheck("marketcap_marketcap_nonnegative_check", table.marketcap),
    nonnegativeCheck("marketcap_shares_nonnegative_check", table.shares),
    index("marketcap_security_id_idx").on(table.securityId).where(sql`${table.securityId} IS NOT NULL`),
    index("marketcap_date_idx").on(table.date),
    index("marketcap_ticker_idx").on(table.ticker),
    index("marketcap_year_month_idx").on(table.year, table.month),
    index("marketcap_created_at_idx").on(table.createdAt),
    index("marketcap_security_id_date_idx").on(table.securityId, table.date).where(sql`${table.securityId} IS NOT NULL`),
    index("marketcap_date_exchange_idx").on(table.date, table.exchange), // Renamed from idx_marketcap_date_exchange
  ]
);

export const bppedd = pgTable(
  "bppedd",
  {
    id: serial("id").primaryKey(),
    securityId: text("security_id").references(() => security.securityId),
    date: timestamp("date", { mode: "date", withTimezone: true }).notNull(),
    ticker: text("ticker").notNull(),
    sourceRef: text("source_ref").notNull(),
    name: text("name"),
    korName: text("kor_name"),
    exchange: text("exchange").notNull(),
    bps: doublePrecision("bps"),
    bpsState: sourceFieldStateEnum("bps_state").notNull(),
    per: doublePrecision("per"),
    perState: sourceFieldStateEnum("per_state").notNull(),
    pbr: doublePrecision("pbr"),
    pbrState: sourceFieldStateEnum("pbr_state").notNull(),
    eps: doublePrecision("eps"),
    epsState: sourceFieldStateEnum("eps_state").notNull(),
    div: doublePrecision("div"),
    divState: sourceFieldStateEnum("div_state").notNull(),
    dps: doublePrecision("dps"),
    dpsState: sourceFieldStateEnum("dps_state").notNull(),
    year: integer("year").notNull(),
    month: integer("month").notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    dailyCheck("bppedd_daily_check", table.date),
    nonemptyCheck("bppedd_exchange_check", table.exchange),
    nonemptyCheck("bppedd_ticker_check", table.ticker),
    nonemptyCheck("bppedd_source_ref_check", table.sourceRef),
    uniqueIndex("bppedd_business_key").on(table.date, table.exchange, table.ticker),
    check("bppedd_year_month_check", sql`${table.year} = extract(year FROM ${table.date} AT TIME ZONE 'Asia/Seoul')
      AND ${table.month} = extract(month FROM ${table.date} AT TIME ZONE 'Asia/Seoul')`),
    rawStateCheck("bppedd_bps_state_check", table.bps, table.bpsState),
    finiteCheck("bppedd_bps_finite_check", table.bps),
    rawStateCheck("bppedd_per_state_check", table.per, table.perState),
    finiteCheck("bppedd_per_finite_check", table.per),
    rawStateCheck("bppedd_pbr_state_check", table.pbr, table.pbrState),
    finiteCheck("bppedd_pbr_finite_check", table.pbr),
    rawStateCheck("bppedd_eps_state_check", table.eps, table.epsState),
    finiteCheck("bppedd_eps_finite_check", table.eps),
    rawStateCheck("bppedd_div_state_check", table.div, table.divState),
    finiteCheck("bppedd_div_finite_check", table.div),
    rawStateCheck("bppedd_dps_state_check", table.dps, table.dpsState),
    finiteCheck("bppedd_dps_finite_check", table.dps),
    index("bppedd_security_id_idx").on(table.securityId).where(sql`${table.securityId} IS NOT NULL`),
    index("bppedd_date_idx").on(table.date),
    index("bppedd_ticker_idx").on(table.ticker),
    index("bppedd_year_month_idx").on(table.year, table.month),
    index("bppedd_created_at_idx").on(table.createdAt),
    index("bppedd_security_id_date_idx").on(table.securityId, table.date).where(sql`${table.securityId} IS NOT NULL`),
    index("bppedd_date_exchange_idx").on(table.date, table.exchange), // Renamed from idx_bppedd_date_exchange
  ]
);

export const stockcodename = pgTable(
  "stockcodename",
  {
    date: timestamp("date", { mode: "date", withTimezone: true }).notNull(),
    ticker: text("ticker").notNull(),
    sourceRef: text("source_ref").notNull(),
    securityId: text("security_id").references(() => security.securityId),
    name: text("name"),
    exchange: text("exchange").notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    dailyCheck("stockcodename_daily_check", table.date),
    nonemptyCheck("stockcodename_exchange_check", table.exchange),
    nonemptyCheck("stockcodename_ticker_check", table.ticker),
    nonemptyCheck("stockcodename_source_ref_check", table.sourceRef),
    primaryKey({ columns: [table.date, table.ticker, table.exchange] }),
    index("stockcodename_security_id_idx").on(table.securityId).where(sql`${table.securityId} IS NOT NULL`),
    index("stockcodename_ticker_idx").on(table.ticker),
    index("stockcodename_name_idx").on(table.name),
    index("stockcodename_exchange_idx").on(table.exchange),
    index("stockcodename_date_exchange_idx").on(table.date, table.exchange),
    index("stockcodename_exchange_ticker_idx").on(table.exchange, table.ticker), // Renamed
  ]
);

export const securityListingPeriod = pgTable("security_listing_period", {
  periodId: text("period_id").primaryKey(),
  securityId: text("security_id").notNull().references(() => security.securityId),
  listingDate: date("listing_date", {mode:"string"}).notNull(),
  delistingDate: date("delisting_date", {mode:"string"}),
  lastPresentOn: date("last_present_on", {mode:"string"}).notNull(),
  listingSourceRef: text("listing_source_ref").notNull(),
  delistingSourceRef: text("delisting_source_ref"),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, table => [
  uniqueIndex("security_listing_period_security_start_unique").on(table.securityId,table.listingDate),
  index("security_listing_period_security_idx").on(table.securityId),
  check("security_listing_period_dates_check", sql`isfinite(${table.listingDate}) AND isfinite(${table.lastPresentOn})
    AND ${table.lastPresentOn} >= ${table.listingDate} AND (${table.delistingDate} IS NULL
      OR (isfinite(${table.delistingDate}) AND ${table.delistingDate} > ${table.lastPresentOn}))`),
  check("security_listing_period_end_proof_check", sql`(${table.delistingDate} IS NULL) = (${table.delistingSourceRef} IS NULL)`),
  nonemptyCheck("security_listing_period_listing_ref_check",table.listingSourceRef),
  nonemptyCheck("security_listing_period_delisting_ref_check",table.delistingSourceRef),
]);

/** Internal source observations and taxonomy used for research and reconciliation. */
export const companyResearch = pgSchema("cd_company_research");
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/** Current-term amounts from the annual major-account API, one fact per disclosed account and receipt. */
export const dartAnnualAccountFact = companyResearch.table("dart_annual_account_fact", {
  corporationCode: text("corporation_code").notNull(),
  receiptNumber: text("receipt_number").notNull(),
  businessYear: integer("business_year").notNull(),
  companyId: text("company_id").references(() => company.companyId, { onDelete: "set null" }),
  sourceStockCode: text("source_stock_code"),
  reportCode: text("report_code").notNull(),
  statementScope: text("statement_scope").notNull(),
  statementCode: text("statement_code").notNull(),
  accountOrder: text("account_order").notNull(),
  accountName: text("account_name").notNull(),
  metric: text("metric").notNull(),
  currentTermName: text("current_term_name").notNull(),
  currentTermPeriod: text("current_term_period").notNull(),
  periodStart: date("period_start"),
  periodEnd: date("period_end"),
  currency: text("currency"),
  rawAmount: text("raw_amount"),
  amount: numeric("amount"),
  sourceRef: text("source_ref").notNull(),
  sourceSha256: text("source_sha256").notNull(),
  sourceRowNumber: integer("source_row_number").notNull(),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
}, (table) => [
  primaryKey({ name: "dart_annual_account_fact_pk", columns: [table.corporationCode, table.receiptNumber,
    table.businessYear, table.statementScope, table.statementCode, table.accountOrder, table.accountName] }),
  index("dart_annual_account_fact_company_year_idx").on(table.companyId, table.businessYear),
  check("dart_annual_account_fact_source_check", sql`${table.corporationCode} ~ '^[0-9]{8}$'
    AND ${table.receiptNumber} ~ '^[0-9]{14}$' AND ${table.reportCode} = '11011' AND ${table.businessYear} >= 2015
    AND (${table.sourceStockCode} IS NULL OR ${table.sourceStockCode} ~ '^[0-9A-Z]{6}$')
    AND ${table.sourceSha256} ~ '^[0-9a-f]{64}$' AND ${table.sourceRowNumber} > 0 AND isfinite(${table.observedAt})
    AND ${table.sourceRef} = 'https://englishdart.fss.or.kr/dsbh001/main.do?rcpNo=' || ${table.receiptNumber}`),
  check("dart_annual_account_fact_statement_check", sql`${table.statementScope} IN ('CFS', 'OFS')
    AND ${table.statementCode} IN ('BS', 'IS', 'CIS')
    AND ${table.metric} IN ('assets', 'liabilities', 'equity', 'revenue', 'operating_revenue', 'operating_profit', 'net_income',
      'interest_revenue', 'net_interest_income', 'net_fee_income')
    AND length(btrim(${table.accountName})) > 0 AND length(btrim(${table.accountOrder})) > 0`),
  check("dart_annual_account_fact_period_check", sql`(${table.periodStart} IS NULL OR isfinite(${table.periodStart}))
    AND (${table.periodEnd} IS NULL OR (isfinite(${table.periodEnd}) AND extract(year from ${table.periodEnd}) = ${table.businessYear}))
    AND (${table.periodStart} IS NULL OR ${table.periodEnd} IS NOT NULL AND ${table.periodStart} <= ${table.periodEnd})`),
  check("dart_annual_account_fact_amount_check", sql`(${table.currency} IS NULL OR ${table.currency} ~ '^[A-Z]{3}$')
    AND (${table.amount} IS NULL OR ${table.rawAmount} IS NOT NULL
      AND ${table.amount} > '-Infinity'::numeric AND ${table.amount} < 'Infinity'::numeric)`),
]);

/** Keep the original KRX response bytes for exact comparison on replay. */
export const gicsSourceResponse = companyResearch.table("gics_source_response", {
  market: text("market").notNull(),
  industryGroup: text("industry_group").notNull(),
  industryGroupName: text("industry_group_name").notNull(),
  asOf: date("as_of").notNull(),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
  sourceRef: text("source_ref").notNull(),
  payload: bytea("payload").notNull(),
}, (table) => [
  primaryKey({ name: "gics_source_response_pk", columns: [table.market, table.industryGroup, table.asOf, table.observedAt] }),
  check("gics_source_response_contract_check", sql`${table.market} IN ('KOSPI', 'KOSDAQ')
    AND ${table.industryGroup} ~ '^[0-9]{4}$' AND isfinite(${table.asOf}) AND isfinite(${table.observedAt})
    AND length(btrim(${table.industryGroupName})) > 0
    AND ${table.sourceRef} = 'https://index.krx.co.kr/contents/MKD/03/0303/03030204/MKD03030204.jsp?gics_ind_grp_cd=' || ${table.industryGroup}
    AND octet_length(${table.payload}) > 0`),
]);

export const gicsSourceSecurity = companyResearch.view("gics_source_security", {
  market: text("market"),
  industryGroup: text("industry_group"),
  industryGroupName: text("industry_group_name"),
  asOf: date("as_of"),
  observedAt: timestamp("observed_at", { withTimezone: true }),
  sourceRef: text("source_ref"),
  stockCode: text("stock_code"),
  stockName: text("stock_name"),
}).as(sql`
  SELECT source.market, source.industry_group, source.industry_group_name,
    source.as_of, source.observed_at, source.source_ref,
    item.value->>'isu_cd' AS stock_code, item.value->>'isu_abbr' AS stock_name
  FROM cd_company_research.gics_source_response source
  CROSS JOIN LATERAL jsonb_array_elements(convert_from(source.payload, 'UTF8')::jsonb->'block1') item
`);

/** Nullable CD links let source observations survive unresolved identity and parent deletion. */
export const companyProfileObservation = companyResearch.table("company_profile_observation", {
  source: text("source").notNull(),
  sourceEntityId: text("source_entity_id").notNull(),
  asOf: date("as_of").notNull(),
  companyId: text("company_id").references(() => company.companyId, { onDelete: "set null" }),
  securityId: text("security_id").references(() => security.securityId, { onDelete: "set null" }),
  sourceRef: text("source_ref").notNull(),
  legalName: text("legal_name"),
  englishName: text("english_name"),
  stockName: text("stock_name"),
  stockCode: text("stock_code"),
  market: text("market"),
  isin: text("isin"),
  chiefExecutive: text("chief_executive"),
  corporationClass: text("corporation_class"),
  corporateRegistrationNumber: text("corporate_registration_number"),
  businessRegistrationNumber: text("business_registration_number"),
  address: text("address"),
  homepage: text("homepage"),
  irHomepage: text("ir_homepage"),
  phone: text("phone"),
  fax: text("fax"),
  industryCode: text("industry_code"),
  industryName: text("industry_name"),
  establishedOn: date("established_on"),
  listedOn: date("listed_on"),
  fiscalClosingMonth: text("fiscal_closing_month"),
  observedAt: timestamp("observed_at", { withTimezone: true }),
  evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ name: "company_profile_observation_pk", columns: [table.source, table.sourceEntityId, table.asOf] }),
  index("company_profile_observation_company_idx").on(table.companyId, table.asOf),
  check("company_profile_observation_source_check", sql`length(btrim(${table.source})) > 0
    AND length(btrim(${table.sourceEntityId})) > 0 AND length(btrim(${table.sourceRef})) > 0 AND isfinite(${table.asOf})`),
  check("company_profile_observation_evidence_check", sql`jsonb_typeof(${table.evidence}) = 'object'`),
  check("company_profile_observation_dates_check", sql`(${table.establishedOn} IS NULL OR isfinite(${table.establishedOn}))
    AND (${table.listedOn} IS NULL OR isfinite(${table.listedOn}))
    AND (${table.observedAt} IS NULL OR isfinite(${table.observedAt}))`),
]);

/** Keep each issuer, security, or filing member assignment at its reported classification level. */
export const industryObservation = companyResearch.table("industry_observation", {
  source: text("source").notNull(),
  sourceEntityId: text("source_entity_id").notNull(),
  subjectKind: text("subject_kind").notNull(),
  asOf: date("as_of").notNull(),
  companyId: text("company_id").references(() => company.companyId, { onDelete: "set null" }),
  securityId: text("security_id").references(() => security.securityId, { onDelete: "set null" }),
  scheme: text("scheme").notNull(),
  edition: text("edition").notNull(),
  classificationLevel: text("classification_level").notNull(),
  code: text("code"),
  name: text("name"),
  validFrom: date("valid_from"),
  validTo: date("valid_to"),
  sourceRef: text("source_ref").notNull(),
  observedAt: timestamp("observed_at", { withTimezone: true }),
  evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ name: "industry_observation_pk", columns: [table.source, table.subjectKind, table.sourceEntityId, table.asOf,
    table.scheme, table.edition, table.classificationLevel] }),
  index("industry_observation_company_idx").on(table.companyId, table.scheme, table.asOf),
  index("industry_observation_security_idx").on(table.securityId, table.scheme, table.asOf),
  check("industry_observation_subject_check", sql`${table.subjectKind} IN ('issuer', 'security', 'filing_member')`),
  check("industry_observation_source_check", sql`length(btrim(${table.source})) > 0
    AND length(btrim(${table.sourceEntityId})) > 0 AND length(btrim(${table.sourceRef})) > 0
    AND length(btrim(${table.scheme})) > 0 AND length(btrim(${table.edition})) > 0
    AND length(btrim(${table.classificationLevel})) > 0`),
  check("industry_observation_value_check", sql`(${table.code} IS NOT NULL OR ${table.name} IS NOT NULL)
    AND (${table.code} IS NULL OR length(btrim(${table.code})) > 0)
    AND (${table.name} IS NULL OR length(btrim(${table.name})) > 0)`),
  check("industry_observation_dates_check", sql`isfinite(${table.asOf})
    AND (${table.validFrom} IS NULL OR isfinite(${table.validFrom}))
    AND (${table.validTo} IS NULL OR isfinite(${table.validTo}))
    AND (${table.observedAt} IS NULL OR isfinite(${table.observedAt}))
    AND (${table.validFrom} IS NULL OR ${table.validTo} IS NULL OR ${table.validFrom} < ${table.validTo})`),
  check("industry_observation_evidence_check", sql`jsonb_typeof(${table.evidence}) = 'object'`),
]);

export const industryClassificationCode = companyResearch.table("industry_classification_code", {
  scheme: text("scheme").notNull(),
  edition: text("edition").notNull(),
  classificationLevel: text("classification_level").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  parentLevel: text("parent_level"),
  parentCode: text("parent_code"),
  effectiveFrom: date("effective_from"),
  sourceRef: text("source_ref").notNull(),
}, (table) => [
  primaryKey({ name: "industry_classification_code_pk", columns: [table.scheme, table.edition,
    table.classificationLevel, table.code] }),
  index("industry_classification_code_lookup_idx").on(table.scheme, table.edition, table.code),
  check("industry_classification_code_definition_check", sql`length(btrim(${table.scheme})) > 0
    AND length(btrim(${table.edition})) > 0 AND length(btrim(${table.classificationLevel})) > 0
    AND length(btrim(${table.code})) > 0 AND length(btrim(${table.name})) > 0
    AND length(btrim(${table.sourceRef})) > 0 AND (${table.effectiveFrom} IS NULL OR isfinite(${table.effectiveFrom}))`),
  check("industry_classification_code_parent_check", sql`(${table.parentLevel} IS NULL AND ${table.parentCode} IS NULL)
    OR (${table.parentLevel} IS NOT NULL AND length(btrim(${table.parentLevel})) > 0
      AND ${table.parentCode} IS NOT NULL AND length(btrim(${table.parentCode})) > 0)`),
]);

/** One observation per filing section. Employee and officer populations can overlap. */
export const dartWorkforceObservation = companyResearch.table("dart_workforce_observation", {
  corporationCode: text("corporation_code").notNull(),
  receiptNumber: text("receipt_number").notNull(),
  businessYear: integer("business_year").notNull(),
  reportCode: text("report_code").notNull(),
  observedOn: date("observed_on").notNull(),
  filedOn: date("filed_on").notNull(),
  sourceKind: text("source_kind").notNull(),
  companyId: text("company_id").references(() => company.companyId, { onDelete: "set null" }),
  countMethod: text("count_method").notNull(),
  sourceRowCount: integer("source_row_count").notNull(),
  employeeCount: integer("employee_count"),
  employeePermanentCount: integer("employee_permanent_count"),
  employeePermanentPartTimeCount: integer("employee_permanent_part_time_count"),
  employeeFixedTermCount: integer("employee_fixed_term_count"),
  employeeFixedTermPartTimeCount: integer("employee_fixed_term_part_time_count"),
  employeeLegacyRegularCount: integer("employee_legacy_regular_count"),
  employeeLegacyContractCount: integer("employee_legacy_contract_count"),
  employeeLegacyOtherCount: integer("employee_legacy_other_count"),
  employeeMaleCount: integer("employee_male_count"),
  employeeFemaleCount: integer("employee_female_count"),
  employeeUnregisteredExecutiveCoverage: text("employee_unregistered_executive_coverage"),
  executiveCount: integer("executive_count"),
  executiveNamedRosterRows: integer("executive_named_roster_rows"),
  executiveRegisteredCount: integer("executive_registered_count"),
  executiveUnregisteredRosterCount: integer("executive_unregistered_roster_count"),
  executiveFullTimeCount: integer("executive_full_time_count"),
  executiveNonFullTimeCount: integer("executive_non_full_time_count"),
  unregisteredExecutiveCompensationCount: integer("unregistered_executive_compensation_count"),
  sourceRef: text("source_ref").notNull(),
  sourceDatasetSha256: text("source_dataset_sha256").notNull(),
  retrievedAt: timestamp("retrieved_at", { withTimezone: true }).notNull(),
}, (table) => [
  primaryKey({ name: "dart_workforce_observation_pk", columns: [table.corporationCode, table.receiptNumber,
    table.observedOn, table.sourceKind] }),
  index("dart_workforce_observation_company_date_idx").on(table.companyId, table.sourceKind, table.observedOn),
  index("dart_workforce_observation_issuer_date_idx").on(table.corporationCode, table.sourceKind, table.observedOn, table.filedOn),
  check("dart_workforce_source_check", sql`${table.corporationCode} ~ '^[0-9]{8}$'
    AND ${table.receiptNumber} ~ '^[0-9]{14}$' AND ${table.reportCode} IN ('11011', '11012', '11013', '11014')
    AND ${table.businessYear} >= 2015 AND ${table.sourceDatasetSha256} ~ '^[0-9a-f]{64}$'
    AND ${table.sourceRef} = 'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=' || ${table.receiptNumber}
    AND ${table.sourceRowCount} > 0`),
  check("dart_workforce_date_check", sql`isfinite(${table.observedOn}) AND isfinite(${table.filedOn})
    AND isfinite(${table.retrievedAt}) AND ${table.observedOn} <= ${table.filedOn}
    AND to_char(${table.filedOn}, 'YYYYMMDD') = substring(${table.receiptNumber}, 1, 8)`),
  check("dart_workforce_count_method_check", sql`(${table.sourceKind} = 'employee_status'
      AND ${table.countMethod} IN ('reported_total', 'reported_breakdown_sum', 'source_blank', 'ambiguous_breakdown'))
    OR (${table.sourceKind} = 'executive_roster'
      AND ${table.countMethod} IN ('distinct_disclosed_officers', 'incomplete_roster', 'source_blank'))
    OR (${table.sourceKind} = 'unregistered_compensation'
      AND ${table.countMethod} IN ('reported_count', 'ambiguous_breakdown', 'source_blank'))`),
  check("dart_workforce_source_count_check", sql`(${table.employeeCount} IS NULL OR ${table.sourceKind} = 'employee_status')
    AND (${table.executiveCount} IS NULL OR ${table.sourceKind} = 'executive_roster')
    AND (${table.unregisteredExecutiveCompensationCount} IS NULL OR ${table.sourceKind} = 'unregistered_compensation')
    AND ((${table.countMethod} IN ('source_blank', 'ambiguous_breakdown', 'incomplete_roster')) =
      (coalesce(${table.employeeCount}, ${table.executiveCount}, ${table.unregisteredExecutiveCompensationCount}) IS NULL))`),
  check("dart_workforce_nonnegative_check", sql`least(${table.employeeCount}, ${table.employeePermanentCount},
    ${table.employeePermanentPartTimeCount}, ${table.employeeFixedTermCount}, ${table.employeeFixedTermPartTimeCount},
    ${table.employeeLegacyRegularCount}, ${table.employeeLegacyContractCount}, ${table.employeeLegacyOtherCount},
    ${table.employeeMaleCount}, ${table.employeeFemaleCount}, ${table.executiveCount}, ${table.executiveNamedRosterRows},
    ${table.executiveRegisteredCount}, ${table.executiveUnregisteredRosterCount}, ${table.executiveFullTimeCount},
    ${table.executiveNonFullTimeCount}, ${table.unregisteredExecutiveCompensationCount}) >= 0`),
  check("dart_workforce_employee_coverage_check", sql`${table.employeeUnregisteredExecutiveCoverage} IS NULL
    OR (${table.sourceKind} = 'employee_status'
      AND ${table.employeeUnregisteredExecutiveCoverage} IN ('unregistered_included', 'unregistered_excluded', 'unspecified', 'mixed'))`),
]);

/** Name events continue through delisted gaps; unknown precision never fabricates an exact date. */
export const securityEvent = pgTable("security_event", {
  eventId: text("event_id").primaryKey(),
  securityId: text("security_id").notNull().references(() => security.securityId),
  companyId: text("company_id").references(() => company.companyId),
  eventType: text("event_type",{enum:['security_name_change','company_name_change','market_transfer']}).notNull(),
  effectiveOn: date("effective_on",{mode:"string"}),
  datePrecision: text("date_precision",{enum:['day','year','unknown']}).notNull(),
  eventYear: integer("event_year"),
  oldName: text("old_name").notNull(), newName: text("new_name").notNull(),
  sourceRef: text("source_ref").notNull(),
  basis: text("basis",{enum:['roster_observed','disclosure','reviewed']}).notNull(),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, table => [
  index("security_event_security_date_idx").on(table.securityId,table.effectiveOn),
  check("security_event_kind_check",sql`${table.eventType} IN ('security_name_change','company_name_change','market_transfer')
    AND (${table.eventType} <> 'company_name_change' OR ${table.companyId} IS NOT NULL)`),
  check("security_event_precision_check",sql`(${table.datePrecision} = 'day' AND ${table.effectiveOn} IS NOT NULL
      AND isfinite(${table.effectiveOn}) AND (${table.eventYear} IS NULL OR ${table.eventYear} = extract(year from ${table.effectiveOn})))
    OR (${table.datePrecision} = 'year' AND ${table.effectiveOn} IS NULL AND ${table.eventYear} IS NOT NULL AND ${table.eventYear} BETWEEN 1 AND 9999)
    OR (${table.datePrecision} = 'unknown' AND ${table.effectiveOn} IS NULL AND ${table.eventYear} IS NULL)`),
  check("security_event_basis_check",sql`${table.basis} IN ('roster_observed','disclosure','reviewed')`),
  check("security_event_changed_name_check",sql`${table.oldName} <> ${table.newName}`),
  nonemptyCheck("security_event_old_name_check",table.oldName),nonemptyCheck("security_event_new_name_check",table.newName),
  nonemptyCheck("security_event_source_ref_check",table.sourceRef),
]);

export const securityRank = pgTable("security_rank", {
  id: bigint("id", { mode: "bigint" }).primaryKey().generatedByDefaultAsIdentity(),
  securityId: text("security_id").notNull().references(() => security.securityId),
  scopeKey: text("scope_key").notNull(),
  metricType: metricTypeEnum("metric_type").notNull(),
  rankDate: timestamp("rank_date", { mode: "date", withTimezone: true }).notNull(),
  currentRank: integer("current_rank"),
  priorRank: integer("prior_rank"),
  value: numeric("value"),
  valueObservedAt: timestamp("value_observed_at", { mode: "date", withTimezone: true }),
  rankingState: rankingStateEnum("ranking_state").notNull(),
  exclusionReason: text("exclusion_reason"),
  evidenceRef: text("evidence_ref").notNull(),
  publicationKey: text("publication_key").notNull().references(() => resultPublication.publicationKey),
  resultRevision: bigint("result_revision", { mode: "bigint" }).notNull(),
  calculationId: uuid("calculation_id").notNull(),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("uq_security_rank_unique_entry").on(table.scopeKey, table.metricType, table.securityId),
  index("idx_security_rank_metric_date_rank").on(table.scopeKey, table.metricType, table.currentRank),
  index("idx_security_rank_security_metric_date").on(table.securityId, table.metricType, table.rankDate),
  index("idx_security_rank_metric_date_value").on(table.scopeKey, table.metricType, table.value),
  index("security_rank_publication_idx").on(table.publicationKey),
  dailyCheck("security_rank_daily_check", table.rankDate),
  dailyCheck("security_rank_observed_daily_check", table.valueObservedAt),
  nonemptyCheck("security_rank_scope_check", table.scopeKey),
  nonemptyCheck("security_rank_evidence_check", table.evidenceRef),
  // The FK checks header existence; tem validates versions, dates and coverage when publishing.
  check("security_rank_publication_key_check", sql`${table.publicationKey} =
    'security_rank/' || ${table.scopeKey} || '/' || ${table.metricType}::text`),
  check("security_rank_revision_check", sql`${table.resultRevision} > 0`),
  check("security_rank_value_check", sql`${table.value} IS NULL OR (${table.value} > '-Infinity'::numeric AND ${table.value} < 'Infinity'::numeric)`),
  check("security_rank_observation_check", sql`(${table.value} IS NULL) = (${table.valueObservedAt} IS NULL)
    AND (${table.valueObservedAt} IS NULL OR ${table.valueObservedAt} <= ${table.rankDate})`),
  check("security_rank_marketcap_integer_check", sql`${table.metricType} <> 'marketcap' OR ${table.value} IS NULL
    OR (${table.value} >= 0 AND ${table.value} = trunc(${table.value}))`),
  check("security_rank_state_check", sql`
    (${table.rankingState} = 'included' AND ${table.value} IS NOT NULL AND ${table.valueObservedAt} IS NOT NULL
      AND ${table.currentRank} IS NOT NULL AND ${table.currentRank} > 0 AND ${table.exclusionReason} IS NULL)
    OR (${table.rankingState} = 'excluded' AND ${table.currentRank} IS NULL AND ${table.exclusionReason} IS NOT NULL
      AND length(btrim(${table.exclusionReason})) > 0)`),
  check("security_rank_prior_check", sql`${table.priorRank} IS NULL OR ${table.priorRank} > 0`),
]);

// =========================================================
// Relations Definitions
// =========================================================

export const companyRelations = relations(company, ({ many }) => ({
  pensions: many(pension),
  securities: many(security),
}));

export const pensionRelations = relations(pension, ({ one }) => ({
  company: one(company, {
    fields: [pension.companyId],
    references: [company.companyId],
  }),
}));

export const securityRelations = relations(security, ({ one, many }) => ({
  company: one(company, {
    fields: [security.companyId],
    references: [company.companyId],
  }),
  prices: many(price),
  marketcaps: many(marketcap),
  bppedds: many(bppedd),
  securityRanks: many(securityRank),
}));

export const priceRelations = relations(price, ({ one }) => ({
  security: one(security, {
    fields: [price.securityId],
    references: [security.securityId],
  }),
}));

export const marketcapRelations = relations(marketcap, ({ one }) => ({
  security: one(security, {
    fields: [marketcap.securityId],
    references: [security.securityId],
  }),
}));

export const bppeddRelations = relations(bppedd, ({ one }) => ({
  security: one(security, {
    fields: [bppedd.securityId],
    references: [security.securityId],
  }),
}));

export const securityRankRelations = relations(securityRank, ({ one }) => ({
  security: one(security, {
    fields: [securityRank.securityId],
    references: [security.securityId],
  }),
}));

// =========================================================
// Type Inference
// =========================================================

// Company Types
export type InsertCompany = typeof company.$inferInsert;
export type SelectCompany = typeof company.$inferSelect;

// Pension Types
export type InsertPension = typeof pension.$inferInsert;
export type SelectPension = typeof pension.$inferSelect;

// DisplayName Types

// SearchName Types

// Security Types
export type InsertSecurity = typeof security.$inferInsert;
export type SelectSecurity = typeof security.$inferSelect;

// Price Types
export type InsertPrice = typeof price.$inferInsert;
export type SelectPrice = typeof price.$inferSelect;

// Marketcap Types
export type InsertMarketcap = typeof marketcap.$inferInsert;
export type SelectMarketcap = typeof marketcap.$inferSelect;

// BPEDD Types (assuming BPEDD is the correct name from bppedd table)
export type InsertBppedd = typeof bppedd.$inferInsert;
export type SelectBppedd = typeof bppedd.$inferSelect;

// Stockcodename Types
export type InsertStockcodename = typeof stockcodename.$inferInsert;
export type SelectStockcodename = typeof stockcodename.$inferSelect;

// Tmp_bppedds Types

// Tmp_marketcaps Types

// Tmp_prices Types

// SecurityRank Types
export type InsertSecurityRank = typeof securityRank.$inferInsert;
export type SelectSecurityRank = typeof securityRank.$inferSelect;

export type InsertResultPublication = typeof resultPublication.$inferInsert;
export type SelectResultPublication = typeof resultPublication.$inferSelect;
