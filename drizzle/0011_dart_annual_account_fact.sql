CREATE TABLE "cd_company_research"."dart_annual_account_fact" (
	"corporation_code" text NOT NULL,
	"receipt_number" text NOT NULL,
	"business_year" integer NOT NULL,
	"company_id" text,
	"source_stock_code" text,
	"report_code" text NOT NULL,
	"statement_scope" text NOT NULL,
	"statement_code" text NOT NULL,
	"account_order" text NOT NULL,
	"account_name" text NOT NULL,
	"metric" text NOT NULL,
	"current_term_name" text NOT NULL,
	"current_term_period" text NOT NULL,
	"period_start" date,
	"period_end" date,
	"currency" text,
	"raw_amount" text,
	"amount" numeric,
	"source_ref" text NOT NULL,
	"source_sha256" text NOT NULL,
	"source_row_number" integer NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "dart_annual_account_fact_pk" PRIMARY KEY("corporation_code","receipt_number","business_year","statement_scope","statement_code","account_order","account_name"),
	CONSTRAINT "dart_annual_account_fact_source_check" CHECK ("cd_company_research"."dart_annual_account_fact"."corporation_code" ~ '^[0-9]{8}$'
    AND "cd_company_research"."dart_annual_account_fact"."receipt_number" ~ '^[0-9]{14}$' AND "cd_company_research"."dart_annual_account_fact"."report_code" = '11011' AND "cd_company_research"."dart_annual_account_fact"."business_year" >= 2015
    AND ("cd_company_research"."dart_annual_account_fact"."source_stock_code" IS NULL OR "cd_company_research"."dart_annual_account_fact"."source_stock_code" ~ '^[0-9A-Z]{6}$')
    AND "cd_company_research"."dart_annual_account_fact"."source_sha256" ~ '^[0-9a-f]{64}$' AND "cd_company_research"."dart_annual_account_fact"."source_row_number" > 0 AND isfinite("cd_company_research"."dart_annual_account_fact"."observed_at")
    AND "cd_company_research"."dart_annual_account_fact"."source_ref" = 'https://englishdart.fss.or.kr/dsbh001/main.do?rcpNo=' || "cd_company_research"."dart_annual_account_fact"."receipt_number"),
	CONSTRAINT "dart_annual_account_fact_statement_check" CHECK ("cd_company_research"."dart_annual_account_fact"."statement_scope" IN ('CFS', 'OFS')
    AND "cd_company_research"."dart_annual_account_fact"."statement_code" IN ('BS', 'IS', 'CIS')
    AND "cd_company_research"."dart_annual_account_fact"."metric" IN ('assets', 'liabilities', 'equity', 'revenue', 'operating_revenue', 'operating_profit', 'net_income',
      'interest_revenue', 'net_interest_income', 'net_fee_income')
    AND length(btrim("cd_company_research"."dart_annual_account_fact"."account_name")) > 0 AND length(btrim("cd_company_research"."dart_annual_account_fact"."account_order")) > 0),
	CONSTRAINT "dart_annual_account_fact_period_check" CHECK (("cd_company_research"."dart_annual_account_fact"."period_start" IS NULL OR isfinite("cd_company_research"."dart_annual_account_fact"."period_start"))
    AND ("cd_company_research"."dart_annual_account_fact"."period_end" IS NULL OR (isfinite("cd_company_research"."dart_annual_account_fact"."period_end") AND extract(year from "cd_company_research"."dart_annual_account_fact"."period_end") = "cd_company_research"."dart_annual_account_fact"."business_year"))
    AND ("cd_company_research"."dart_annual_account_fact"."period_start" IS NULL OR "cd_company_research"."dart_annual_account_fact"."period_end" IS NOT NULL AND "cd_company_research"."dart_annual_account_fact"."period_start" <= "cd_company_research"."dart_annual_account_fact"."period_end")),
	CONSTRAINT "dart_annual_account_fact_amount_check" CHECK (("cd_company_research"."dart_annual_account_fact"."currency" IS NULL OR "cd_company_research"."dart_annual_account_fact"."currency" ~ '^[A-Z]{3}$')
    AND ("cd_company_research"."dart_annual_account_fact"."amount" IS NULL OR "cd_company_research"."dart_annual_account_fact"."raw_amount" IS NOT NULL
      AND "cd_company_research"."dart_annual_account_fact"."amount" > '-Infinity'::numeric AND "cd_company_research"."dart_annual_account_fact"."amount" < 'Infinity'::numeric))
);
--> statement-breakpoint
ALTER TABLE "cd_company_research"."dart_annual_account_fact" ADD CONSTRAINT "dart_annual_account_fact_company_id_company_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("company_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dart_annual_account_fact_company_year_idx" ON "cd_company_research"."dart_annual_account_fact" USING btree ("company_id","business_year");