CREATE TABLE "cd_company_research"."gics_source_response" (
	"market" text NOT NULL,
	"industry_group" text NOT NULL,
	"industry_group_name" text NOT NULL,
	"as_of" date NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"source_ref" text NOT NULL,
	"payload" "bytea" NOT NULL,
	CONSTRAINT "gics_source_response_pk" PRIMARY KEY("market","industry_group","as_of","observed_at"),
	CONSTRAINT "gics_source_response_contract_check" CHECK ("cd_company_research"."gics_source_response"."market" IN ('KOSPI', 'KOSDAQ')
    AND "cd_company_research"."gics_source_response"."industry_group" ~ '^[0-9]{4}$' AND isfinite("cd_company_research"."gics_source_response"."as_of") AND isfinite("cd_company_research"."gics_source_response"."observed_at")
    AND length(btrim("cd_company_research"."gics_source_response"."industry_group_name")) > 0
    AND "cd_company_research"."gics_source_response"."source_ref" = 'https://index.krx.co.kr/contents/MKD/03/0303/03030204/MKD03030204.jsp?gics_ind_grp_cd=' || "cd_company_research"."gics_source_response"."industry_group"
    AND octet_length("cd_company_research"."gics_source_response"."payload") > 0)
);
--> statement-breakpoint
CREATE VIEW "cd_company_research"."gics_source_security" AS (
  SELECT source.market, source.industry_group, source.industry_group_name,
    source.as_of, source.observed_at, source.source_ref,
    item.value->>'isu_cd' AS stock_code, item.value->>'isu_abbr' AS stock_name
  FROM cd_company_research.gics_source_response source
  CROSS JOIN LATERAL jsonb_array_elements(convert_from(source.payload, 'UTF8')::jsonb->'block1') item
);