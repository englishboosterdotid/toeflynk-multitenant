CREATE TABLE "exam_reminders" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"exam_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "exam_reminders_uniq" ON "exam_reminders" USING btree ("exam_id","user_id");--> statement-breakpoint
CREATE INDEX "exam_reminders_exam_idx" ON "exam_reminders" USING btree ("exam_id");