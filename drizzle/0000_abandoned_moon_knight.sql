CREATE TABLE "answers" (
	"id" text PRIMARY KEY NOT NULL,
	"attempt_id" text NOT NULL,
	"attempt_item_id" text NOT NULL,
	"question_id" text NOT NULL,
	"response_json" jsonb,
	"is_correct" boolean,
	"score_raw" integer,
	"max_points" integer,
	"graded_by" text,
	"graded_at" timestamp with time zone,
	"rubric_json" jsonb,
	"flagged" boolean DEFAULT false NOT NULL,
	"rev" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attempt_events" (
	"id" text PRIMARY KEY NOT NULL,
	"attempt_id" text NOT NULL,
	"type" text NOT NULL,
	"payload_json" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attempt_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"attempt_id" text NOT NULL,
	"template_part_id" text NOT NULL,
	"group_id" text,
	"position" integer DEFAULT 0 NOT NULL,
	"title" text,
	"body" text,
	"audio_url" text,
	"image_url" text
);
--> statement-breakpoint
CREATE TABLE "attempt_items" (
	"id" text PRIMARY KEY NOT NULL,
	"attempt_id" text NOT NULL,
	"template_part_id" text NOT NULL,
	"group_id" text,
	"question_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"group_position" integer DEFAULT 0 NOT NULL,
	"option_order_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"points_snapshot" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attempt_violations" (
	"id" text PRIMARY KEY NOT NULL,
	"attempt_id" text NOT NULL,
	"type" text NOT NULL,
	"severity" text DEFAULT 'minor' NOT NULL,
	"meta_json" jsonb,
	"ip" text,
	"user_agent" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"user_id" text NOT NULL,
	"exam_id" text NOT NULL,
	"template_version_id" text NOT NULL,
	"entitlement_id" text,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"attempt_token" text NOT NULL,
	"random_seed" text NOT NULL,
	"algorithm_version" integer DEFAULT 1 NOT NULL,
	"blueprint_json" jsonb,
	"section_states_json" jsonb,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"submitted_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"raw_json" jsonb,
	"scaled_json" jsonb,
	"band" integer,
	"total_score" integer,
	"integrity_score" integer DEFAULT 100 NOT NULL,
	"flagged" boolean DEFAULT false NOT NULL,
	"flag_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ip" text,
	"user_agent" text,
	"device_fingerprint" text,
	"graded_by" text,
	"graded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text,
	"actor_id" text,
	"action" text NOT NULL,
	"entity" text,
	"entity_id" text,
	"before_json" jsonb,
	"after_json" jsonb,
	"ip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "certificates" (
	"id" text PRIMARY KEY NOT NULL,
	"attempt_id" text NOT NULL,
	"tenant_id" text NOT NULL,
	"serial" text NOT NULL,
	"verify_code" text NOT NULL,
	"holder_name" text NOT NULL,
	"exam_title" text NOT NULL,
	"exam_type" text NOT NULL,
	"score_label" text NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload_hash" text NOT NULL,
	"signature" text NOT NULL,
	"status" text DEFAULT 'valid' NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text
);
--> statement-breakpoint
CREATE TABLE "entitlements" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"user_id" text NOT NULL,
	"package_id" text NOT NULL,
	"exam_id" text NOT NULL,
	"order_id" text,
	"exam_type" text NOT NULL,
	"attempts_total" integer DEFAULT 1 NOT NULL,
	"attempts_used" integer DEFAULT 0 NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exam_templates" (
	"id" text PRIMARY KEY NOT NULL,
	"exam_type" text NOT NULL,
	"name" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"scoring_profile_id" text,
	"settings_json" jsonb,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exams" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"template_version_id" text NOT NULL,
	"exam_type" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ledger" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"type" text NOT NULL,
	"order_id" text,
	"payout_id" text,
	"amount_idr" integer NOT NULL,
	"balance_after" integer NOT NULL,
	"memo" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" text PRIMARY KEY NOT NULL,
	"invoice_no" text NOT NULL,
	"tenant_id" text NOT NULL,
	"user_id" text NOT NULL,
	"package_id" text NOT NULL,
	"amount_idr" integer NOT NULL,
	"commission_bps" integer DEFAULT 500 NOT NULL,
	"commission_idr" integer DEFAULT 0 NOT NULL,
	"reseller_net_idr" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"provider" text DEFAULT 'mock' NOT NULL,
	"provider_ref" text,
	"redirect_url" text,
	"paid_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "packages" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"exam_id" text NOT NULL,
	"name" text NOT NULL,
	"exam_type" text NOT NULL,
	"description" text,
	"price_idr" integer DEFAULT 0 NOT NULL,
	"duration_days" integer DEFAULT 30 NOT NULL,
	"attempt_limit" integer DEFAULT 1 NOT NULL,
	"features_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "part_families" (
	"id" text PRIMARY KEY NOT NULL,
	"exam_type" text NOT NULL,
	"skill" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "password_resets" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"provider" text NOT NULL,
	"provider_txn_id" text,
	"method" text,
	"amount_idr" integer NOT NULL,
	"status" text NOT NULL,
	"raw_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payouts" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"amount_idr" integer NOT NULL,
	"method" text DEFAULT 'bank_transfer' NOT NULL,
	"account_json" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by" text NOT NULL,
	"reviewed_by" text,
	"proof_url" text,
	"note" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_bank" (
	"id" text PRIMARY KEY NOT NULL,
	"family_id" text NOT NULL,
	"group_id" text,
	"type" text DEFAULT 'mc' NOT NULL,
	"stem" text NOT NULL,
	"options_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"correct_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"audio_url" text,
	"image_url" text,
	"difficulty" text DEFAULT 'medium' NOT NULL,
	"explanation" text,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"superseded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"family_id" text NOT NULL,
	"title" text,
	"body" text,
	"audio_url" text,
	"image_url" text,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "score_bands" (
	"id" text PRIMARY KEY NOT NULL,
	"profile_id" text NOT NULL,
	"part_key" text NOT NULL,
	"level" text DEFAULT 'section' NOT NULL,
	"raw_min" integer NOT NULL,
	"raw_max" integer NOT NULL,
	"out_min" integer NOT NULL,
	"out_max" integer NOT NULL,
	"mode" text DEFAULT 'linear' NOT NULL,
	"map_json" jsonb
);
--> statement-breakpoint
CREATE TABLE "scoring_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text,
	"exam_type" text NOT NULL,
	"name" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"config_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" text PRIMARY KEY NOT NULL,
	"scope" text DEFAULT 'platform' NOT NULL,
	"tenant_id" text,
	"key" text NOT NULL,
	"value_json" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_documents" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"draft_json" jsonb,
	"published_json" jsonb,
	"version" integer DEFAULT 1 NOT NULL,
	"published_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "site_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"json" jsonb,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "template_parts" (
	"id" text PRIMARY KEY NOT NULL,
	"section_id" text NOT NULL,
	"family_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"instructions" text,
	"question_count" integer DEFAULT 0 NOT NULL,
	"group_mode" text DEFAULT 'single' NOT NULL,
	"group_count" integer DEFAULT 0 NOT NULL,
	"questions_per_group" integer DEFAULT 0 NOT NULL,
	"audio_mode" text DEFAULT 'per_question' NOT NULL,
	"difficulty_mix_json" jsonb,
	"pool_min" integer DEFAULT 0 NOT NULL,
	"on_shortfall" text DEFAULT 'fail' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "template_sections" (
	"id" text PRIMARY KEY NOT NULL,
	"template_id" text NOT NULL,
	"skill" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"duration_min" integer DEFAULT 25 NOT NULL,
	"instructions" text
);
--> statement-breakpoint
CREATE TABLE "tenant_members" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'student' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"owner_user_id" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"commission_bps" integer DEFAULT 500 NOT NULL,
	"balance_idr" integer DEFAULT 0 NOT NULL,
	"logo_url" text,
	"description" text,
	"default_locale" text DEFAULT 'id' NOT NULL,
	"brand_json" jsonb,
	"contact_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "uploads" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text,
	"provider" text DEFAULT 'r2' NOT NULL,
	"bucket" text,
	"key" text NOT NULL,
	"url" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"uploaded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"locale" text DEFAULT 'id' NOT NULL,
	"is_superadmin" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"avatar_url" text,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"event_id" text NOT NULL,
	"payload_json" jsonb,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "answers_item_uniq" ON "answers" USING btree ("attempt_item_id");--> statement-breakpoint
CREATE INDEX "answers_attempt_idx" ON "answers" USING btree ("attempt_id");--> statement-breakpoint
CREATE INDEX "attempt_events_attempt_idx" ON "attempt_events" USING btree ("attempt_id","at");--> statement-breakpoint
CREATE INDEX "attempt_groups_idx" ON "attempt_groups" USING btree ("attempt_id","position");--> statement-breakpoint
CREATE INDEX "attempt_items_idx" ON "attempt_items" USING btree ("attempt_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "attempt_items_uniq" ON "attempt_items" USING btree ("attempt_id","question_id");--> statement-breakpoint
CREATE INDEX "violations_attempt_idx" ON "attempt_violations" USING btree ("attempt_id","at");--> statement-breakpoint
CREATE INDEX "attempts_user_idx" ON "attempts" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "attempts_exam_idx" ON "attempts" USING btree ("exam_id","status");--> statement-breakpoint
CREATE INDEX "attempts_tenant_idx" ON "attempts" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "audit_tenant_idx" ON "audit_log" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "certificates_attempt_idx" ON "certificates" USING btree ("attempt_id");--> statement-breakpoint
CREATE UNIQUE INDEX "certificates_serial_idx" ON "certificates" USING btree ("serial");--> statement-breakpoint
CREATE UNIQUE INDEX "certificates_code_idx" ON "certificates" USING btree ("verify_code");--> statement-breakpoint
CREATE INDEX "entitlements_user_idx" ON "entitlements" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "entitlements_tenant_idx" ON "entitlements" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "exam_templates_version_idx" ON "exam_templates" USING btree ("exam_type","version");--> statement-breakpoint
CREATE INDEX "exam_templates_status_idx" ON "exam_templates" USING btree ("exam_type","status");--> statement-breakpoint
CREATE INDEX "exams_tenant_idx" ON "exams" USING btree ("tenant_id","is_active");--> statement-breakpoint
CREATE INDEX "exams_template_idx" ON "exams" USING btree ("template_version_id");--> statement-breakpoint
CREATE INDEX "ledger_tenant_idx" ON "ledger" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_invoice_idx" ON "orders" USING btree ("invoice_no");--> statement-breakpoint
CREATE INDEX "orders_tenant_idx" ON "orders" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "orders_user_idx" ON "orders" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "orders_provider_idx" ON "orders" USING btree ("provider","provider_ref");--> statement-breakpoint
CREATE INDEX "packages_tenant_idx" ON "packages" USING btree ("tenant_id","is_active");--> statement-breakpoint
CREATE INDEX "packages_exam_idx" ON "packages" USING btree ("exam_id");--> statement-breakpoint
CREATE UNIQUE INDEX "part_families_code_idx" ON "part_families" USING btree ("code");--> statement-breakpoint
CREATE INDEX "part_families_exam_idx" ON "part_families" USING btree ("exam_type","skill");--> statement-breakpoint
CREATE INDEX "payments_order_idx" ON "payments" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "payouts_tenant_idx" ON "payouts" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "question_bank_family_idx" ON "question_bank" USING btree ("family_id","status");--> statement-breakpoint
CREATE INDEX "question_bank_group_idx" ON "question_bank" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "question_groups_family_idx" ON "question_groups" USING btree ("family_id","position");--> statement-breakpoint
CREATE INDEX "score_bands_profile_idx" ON "score_bands" USING btree ("profile_id","part_key");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_idx" ON "sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "settings_scope_tenant_key_uniq" ON "settings" USING btree ("scope","tenant_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "site_documents_tenant_idx" ON "site_documents" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "site_revisions_tenant_idx" ON "site_revisions" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "template_parts_section_idx" ON "template_parts" USING btree ("section_id","position");--> statement-breakpoint
CREATE INDEX "template_parts_family_idx" ON "template_parts" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "template_sections_idx" ON "template_sections" USING btree ("template_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_members_uniq" ON "tenant_members" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE INDEX "tenant_members_user_idx" ON "tenant_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tenants_slug_idx" ON "tenants" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "uploads_tenant_idx" ON "uploads" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uploads_key_idx" ON "uploads" USING btree ("key");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_idx" ON "users" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_events_uniq" ON "webhook_events" USING btree ("provider","event_id");