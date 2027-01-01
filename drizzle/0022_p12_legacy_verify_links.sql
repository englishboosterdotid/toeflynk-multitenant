CREATE TABLE IF NOT EXISTS "legacy_verify_links" (
	"old_result_id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"attempt_id" text,
	"verify_code" text,
	"holder_name" text NOT NULL,
	"exam_title" text NOT NULL,
	"total_score" integer,
	"taken_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
