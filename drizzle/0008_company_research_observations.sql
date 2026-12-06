CREATE SCHEMA "cd_company_research";
--> statement-breakpoint
CREATE TABLE "cd_company_research"."company_profile_observation" (
	"source" text NOT NULL,
	"source_entity_id" text NOT NULL,
	"as_of" date NOT NULL,
	"company_id" text,
	"security_id" text,
	"source_ref" text NOT NULL,
	"legal_name" text,
	"english_name" text,
	"stock_name" text,
	"stock_code" text,
	"market" text,
	"isin" text,
	"chief_executive" text,
	"corporation_class" text,
	"corporate_registration_number" text,
	"business_registration_number" text,
	"address" text,
	"homepage" text,
	"ir_homepage" text,
	"phone" text,
	"fax" text,
	"industry_code" text,
	"industry_name" text,
	"established_on" date,
	"listed_on" date,
	"fiscal_closing_month" text,
	"observed_at" timestamp with time zone,
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_profile_observation_pk" PRIMARY KEY("source","source_entity_id","as_of"),
	CONSTRAINT "company_profile_observation_source_check" CHECK (length(btrim("cd_company_research"."company_profile_observation"."source")) > 0
    AND length(btrim("cd_company_research"."company_profile_observation"."source_entity_id")) > 0 AND length(btrim("cd_company_research"."company_profile_observation"."source_ref")) > 0 AND isfinite("cd_company_research"."company_profile_observation"."as_of")),
	CONSTRAINT "company_profile_observation_evidence_check" CHECK (jsonb_typeof("cd_company_research"."company_profile_observation"."evidence") = 'object'),
	CONSTRAINT "company_profile_observation_dates_check" CHECK (("cd_company_research"."company_profile_observation"."established_on" IS NULL OR isfinite("cd_company_research"."company_profile_observation"."established_on"))
    AND ("cd_company_research"."company_profile_observation"."listed_on" IS NULL OR isfinite("cd_company_research"."company_profile_observation"."listed_on"))
    AND ("cd_company_research"."company_profile_observation"."observed_at" IS NULL OR isfinite("cd_company_research"."company_profile_observation"."observed_at")))
);
--> statement-breakpoint
CREATE TABLE "cd_company_research"."industry_observation" (
	"source" text NOT NULL,
	"source_entity_id" text NOT NULL,
	"subject_kind" text NOT NULL,
	"as_of" date NOT NULL,
	"company_id" text,
	"security_id" text,
	"scheme" text NOT NULL,
	"edition" text NOT NULL,
	"classification_level" text NOT NULL,
	"code" text,
	"name" text,
	"valid_from" date,
	"valid_to" date,
	"source_ref" text NOT NULL,
	"observed_at" timestamp with time zone,
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "industry_observation_pk" PRIMARY KEY("source","subject_kind","source_entity_id","as_of","scheme","edition","classification_level"),
	CONSTRAINT "industry_observation_subject_check" CHECK ("cd_company_research"."industry_observation"."subject_kind" IN ('issuer', 'security', 'filing_member')),
	CONSTRAINT "industry_observation_source_check" CHECK (length(btrim("cd_company_research"."industry_observation"."source")) > 0
    AND length(btrim("cd_company_research"."industry_observation"."source_entity_id")) > 0 AND length(btrim("cd_company_research"."industry_observation"."source_ref")) > 0
    AND length(btrim("cd_company_research"."industry_observation"."scheme")) > 0 AND length(btrim("cd_company_research"."industry_observation"."edition")) > 0
    AND length(btrim("cd_company_research"."industry_observation"."classification_level")) > 0),
	CONSTRAINT "industry_observation_value_check" CHECK (("cd_company_research"."industry_observation"."code" IS NOT NULL OR "cd_company_research"."industry_observation"."name" IS NOT NULL)
    AND ("cd_company_research"."industry_observation"."code" IS NULL OR length(btrim("cd_company_research"."industry_observation"."code")) > 0)
    AND ("cd_company_research"."industry_observation"."name" IS NULL OR length(btrim("cd_company_research"."industry_observation"."name")) > 0)),
	CONSTRAINT "industry_observation_dates_check" CHECK (isfinite("cd_company_research"."industry_observation"."as_of")
    AND ("cd_company_research"."industry_observation"."valid_from" IS NULL OR isfinite("cd_company_research"."industry_observation"."valid_from"))
    AND ("cd_company_research"."industry_observation"."valid_to" IS NULL OR isfinite("cd_company_research"."industry_observation"."valid_to"))
    AND ("cd_company_research"."industry_observation"."observed_at" IS NULL OR isfinite("cd_company_research"."industry_observation"."observed_at"))
    AND ("cd_company_research"."industry_observation"."valid_from" IS NULL OR "cd_company_research"."industry_observation"."valid_to" IS NULL OR "cd_company_research"."industry_observation"."valid_from" < "cd_company_research"."industry_observation"."valid_to")),
	CONSTRAINT "industry_observation_evidence_check" CHECK (jsonb_typeof("cd_company_research"."industry_observation"."evidence") = 'object')
);
--> statement-breakpoint
ALTER TABLE "cd_company_research"."company_profile_observation" ADD CONSTRAINT "company_profile_observation_company_id_company_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("company_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cd_company_research"."company_profile_observation" ADD CONSTRAINT "company_profile_observation_security_id_security_security_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."security"("security_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cd_company_research"."industry_observation" ADD CONSTRAINT "industry_observation_company_id_company_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("company_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cd_company_research"."industry_observation" ADD CONSTRAINT "industry_observation_security_id_security_security_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."security"("security_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "company_profile_observation_company_idx" ON "cd_company_research"."company_profile_observation" USING btree ("company_id","as_of");--> statement-breakpoint
CREATE INDEX "industry_observation_company_idx" ON "cd_company_research"."industry_observation" USING btree ("company_id","scheme","as_of");--> statement-breakpoint
CREATE INDEX "industry_observation_security_idx" ON "cd_company_research"."industry_observation" USING btree ("security_id","scheme","as_of");