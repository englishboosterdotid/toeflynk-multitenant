CREATE TABLE "student_profiles" (
	"tenant_id" text NOT NULL,
	"user_id" text NOT NULL,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"note" text,
	"source" text,
	"last_contacted_at" timestamp with time zone,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "student_profiles_uniq" ON "student_profiles" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE INDEX "student_profiles_tenant_idx" ON "student_profiles" USING btree ("tenant_id","updated_at");