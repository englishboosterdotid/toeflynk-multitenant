CREATE TABLE "affiliate_payouts" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"affiliate_id" text NOT NULL,
	"amount_idr" integer NOT NULL,
	"bank" text NOT NULL,
	"account_number" text NOT NULL,
	"account_holder" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by" text NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"proof_url" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"invoice_no" text NOT NULL,
	"tenant_id" text NOT NULL,
	"requested_by" text NOT NULL,
	"plan_id" text NOT NULL,
	"tier" text NOT NULL,
	"amount_idr" integer NOT NULL,
	"period_days" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"provider" text DEFAULT 'mock' NOT NULL,
	"provider_ref" text,
	"instructions" jsonb,
	"paid_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "affiliate_payouts_tenant_idx" ON "affiliate_payouts" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "affiliate_payouts_affiliate_idx" ON "affiliate_payouts" USING btree ("affiliate_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_orders_invoice_idx" ON "subscription_orders" USING btree ("invoice_no");--> statement-breakpoint
CREATE INDEX "subscription_orders_tenant_idx" ON "subscription_orders" USING btree ("tenant_id","status");