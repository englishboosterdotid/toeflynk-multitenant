ALTER TABLE "exams" ADD COLUMN "schedule_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "schedule_end" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "access_token" text;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "settings_json" jsonb;