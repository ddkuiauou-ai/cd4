CREATE TABLE "cd_company_research"."industry_classification_code" (
	"scheme" text NOT NULL,
	"edition" text NOT NULL,
	"classification_level" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"parent_level" text,
	"parent_code" text,
	"effective_from" date,
	"source_ref" text NOT NULL,
	CONSTRAINT "industry_classification_code_pk" PRIMARY KEY("scheme","edition","classification_level","code"),
	CONSTRAINT "industry_classification_code_definition_check" CHECK (length(btrim("cd_company_research"."industry_classification_code"."scheme")) > 0
    AND length(btrim("cd_company_research"."industry_classification_code"."edition")) > 0 AND length(btrim("cd_company_research"."industry_classification_code"."classification_level")) > 0
    AND length(btrim("cd_company_research"."industry_classification_code"."code")) > 0 AND length(btrim("cd_company_research"."industry_classification_code"."name")) > 0
    AND length(btrim("cd_company_research"."industry_classification_code"."source_ref")) > 0 AND ("cd_company_research"."industry_classification_code"."effective_from" IS NULL OR isfinite("cd_company_research"."industry_classification_code"."effective_from"))),
	CONSTRAINT "industry_classification_code_parent_check" CHECK (("cd_company_research"."industry_classification_code"."parent_level" IS NULL AND "cd_company_research"."industry_classification_code"."parent_code" IS NULL)
    OR ("cd_company_research"."industry_classification_code"."parent_level" IS NOT NULL AND length(btrim("cd_company_research"."industry_classification_code"."parent_level")) > 0
      AND "cd_company_research"."industry_classification_code"."parent_code" IS NOT NULL AND length(btrim("cd_company_research"."industry_classification_code"."parent_code")) > 0))
);
--> statement-breakpoint
CREATE INDEX "industry_classification_code_lookup_idx" ON "cd_company_research"."industry_classification_code" USING btree ("scheme","edition","code");