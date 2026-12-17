CREATE TABLE "access_vouchers" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"package_id" text NOT NULL,
	"code" text NOT NULL,
	"batch_id" text,
	"duration_days" integer,
	"attempt_limit" integer,
	"max_uses" integer DEFAULT 1 NOT NULL,
	"used_count" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone,
	"status" text DEFAULT 'active' NOT NULL,
	"note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "voucher_redemptions" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"voucher_id" text NOT NULL,
	"user_id" text NOT NULL,
	"entitlement_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "reminder_sent_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "access_vouchers_code_idx" ON "access_vouchers" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE INDEX "access_vouchers_tenant_idx" ON "access_vouchers" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "access_vouchers_batch_idx" ON "access_vouchers" USING btree ("tenant_id","batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "voucher_redemptions_uniq" ON "voucher_redemptions" USING btree ("voucher_id","user_id");--> statement-breakpoint
CREATE INDEX "voucher_redemptions_voucher_idx" ON "voucher_redemptions" USING btree ("voucher_id");