CREATE TABLE "cd_company_research"."dart_workforce_observation" (
	"corporation_code" text NOT NULL,
	"receipt_number" text NOT NULL,
	"business_year" integer NOT NULL,
	"report_code" text NOT NULL,
	"observed_on" date NOT NULL,
	"filed_on" date NOT NULL,
	"source_kind" text NOT NULL,
	"company_id" text,
	"count_method" text NOT NULL,
	"source_row_count" integer NOT NULL,
	"employee_count" integer,
	"employee_permanent_count" integer,
	"employee_permanent_part_time_count" integer,
	"employee_fixed_term_count" integer,
	"employee_fixed_term_part_time_count" integer,
	"employee_legacy_regular_count" integer,
	"employee_legacy_contract_count" integer,
	"employee_legacy_other_count" integer,
	"employee_male_count" integer,
	"employee_female_count" integer,
	"employee_unregistered_executive_coverage" text,
	"executive_count" integer,
	"executive_named_roster_rows" integer,
	"executive_registered_count" integer,
	"executive_unregistered_roster_count" integer,
	"executive_full_time_count" integer,
	"executive_non_full_time_count" integer,
	"unregistered_executive_compensation_count" integer,
	"source_ref" text NOT NULL,
	"source_dataset_sha256" text NOT NULL,
	"retrieved_at" timestamp with time zone NOT NULL,
	CONSTRAINT "dart_workforce_observation_pk" PRIMARY KEY("corporation_code","receipt_number","observed_on","source_kind"),
	CONSTRAINT "dart_workforce_source_check" CHECK ("cd_company_research"."dart_workforce_observation"."corporation_code" ~ '^[0-9]{8}$'
    AND "cd_company_research"."dart_workforce_observation"."receipt_number" ~ '^[0-9]{14}$' AND "cd_company_research"."dart_workforce_observation"."report_code" IN ('11011', '11012', '11013', '11014')
    AND "cd_company_research"."dart_workforce_observation"."business_year" >= 2015 AND "cd_company_research"."dart_workforce_observation"."source_dataset_sha256" ~ '^[0-9a-f]{64}$'
    AND "cd_company_research"."dart_workforce_observation"."source_ref" = 'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=' || "cd_company_research"."dart_workforce_observation"."receipt_number"
    AND "cd_company_research"."dart_workforce_observation"."source_row_count" > 0),
	CONSTRAINT "dart_workforce_date_check" CHECK (isfinite("cd_company_research"."dart_workforce_observation"."observed_on") AND isfinite("cd_company_research"."dart_workforce_observation"."filed_on")
    AND isfinite("cd_company_research"."dart_workforce_observation"."retrieved_at") AND "cd_company_research"."dart_workforce_observation"."observed_on" <= "cd_company_research"."dart_workforce_observation"."filed_on"
    AND to_char("cd_company_research"."dart_workforce_observation"."filed_on", 'YYYYMMDD') = substring("cd_company_research"."dart_workforce_observation"."receipt_number", 1, 8)),
	CONSTRAINT "dart_workforce_count_method_check" CHECK (("cd_company_research"."dart_workforce_observation"."source_kind" = 'employee_status'
      AND "cd_company_research"."dart_workforce_observation"."count_method" IN ('reported_total', 'reported_breakdown_sum', 'source_blank', 'ambiguous_breakdown'))
    OR ("cd_company_research"."dart_workforce_observation"."source_kind" = 'executive_roster'
      AND "cd_company_research"."dart_workforce_observation"."count_method" IN ('distinct_disclosed_officers', 'incomplete_roster', 'source_blank'))
    OR ("cd_company_research"."dart_workforce_observation"."source_kind" = 'unregistered_compensation'
      AND "cd_company_research"."dart_workforce_observation"."count_method" IN ('reported_count', 'ambiguous_breakdown', 'source_blank'))),
	CONSTRAINT "dart_workforce_source_count_check" CHECK (("cd_company_research"."dart_workforce_observation"."employee_count" IS NULL OR "cd_company_research"."dart_workforce_observation"."source_kind" = 'employee_status')
    AND ("cd_company_research"."dart_workforce_observation"."executive_count" IS NULL OR "cd_company_research"."dart_workforce_observation"."source_kind" = 'executive_roster')
    AND ("cd_company_research"."dart_workforce_observation"."unregistered_executive_compensation_count" IS NULL OR "cd_company_research"."dart_workforce_observation"."source_kind" = 'unregistered_compensation')
    AND (("cd_company_research"."dart_workforce_observation"."count_method" IN ('source_blank', 'ambiguous_breakdown', 'incomplete_roster')) =
      (coalesce("cd_company_research"."dart_workforce_observation"."employee_count", "cd_company_research"."dart_workforce_observation"."executive_count", "cd_company_research"."dart_workforce_observation"."unregistered_executive_compensation_count") IS NULL))),
	CONSTRAINT "dart_workforce_nonnegative_check" CHECK (least("cd_company_research"."dart_workforce_observation"."employee_count", "cd_company_research"."dart_workforce_observation"."employee_permanent_count",
    "cd_company_research"."dart_workforce_observation"."employee_permanent_part_time_count", "cd_company_research"."dart_workforce_observation"."employee_fixed_term_count", "cd_company_research"."dart_workforce_observation"."employee_fixed_term_part_time_count",
    "cd_company_research"."dart_workforce_observation"."employee_legacy_regular_count", "cd_company_research"."dart_workforce_observation"."employee_legacy_contract_count", "cd_company_research"."dart_workforce_observation"."employee_legacy_other_count",
    "cd_company_research"."dart_workforce_observation"."employee_male_count", "cd_company_research"."dart_workforce_observation"."employee_female_count", "cd_company_research"."dart_workforce_observation"."executive_count", "cd_company_research"."dart_workforce_observation"."executive_named_roster_rows",
    "cd_company_research"."dart_workforce_observation"."executive_registered_count", "cd_company_research"."dart_workforce_observation"."executive_unregistered_roster_count", "cd_company_research"."dart_workforce_observation"."executive_full_time_count",
    "cd_company_research"."dart_workforce_observation"."executive_non_full_time_count", "cd_company_research"."dart_workforce_observation"."unregistered_executive_compensation_count") >= 0),
	CONSTRAINT "dart_workforce_employee_coverage_check" CHECK ("cd_company_research"."dart_workforce_observation"."employee_unregistered_executive_coverage" IS NULL
    OR ("cd_company_research"."dart_workforce_observation"."source_kind" = 'employee_status'
      AND "cd_company_research"."dart_workforce_observation"."employee_unregistered_executive_coverage" IN ('unregistered_included', 'unregistered_excluded', 'unspecified', 'mixed')))
);
--> statement-breakpoint
ALTER TABLE "cd_company_research"."dart_workforce_observation" ADD CONSTRAINT "dart_workforce_observation_company_id_company_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("company_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dart_workforce_observation_company_date_idx" ON "cd_company_research"."dart_workforce_observation" USING btree ("company_id","source_kind","observed_on");--> statement-breakpoint
CREATE INDEX "dart_workforce_observation_issuer_date_idx" ON "cd_company_research"."dart_workforce_observation" USING btree ("corporation_code","source_kind","observed_on","filed_on");