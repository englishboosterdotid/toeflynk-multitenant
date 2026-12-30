CREATE TABLE "tenant_ai_settings" (
  "tenant_id" text PRIMARY KEY NOT NULL,
  "provider" text DEFAULT 'inherit' NOT NULL,
  "api_key_enc" text,
  "model" text,
  "base_url" text,
  "monthly_limit" integer DEFAULT 0 NOT NULL,
  "updated_by" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
