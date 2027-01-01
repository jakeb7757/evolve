ALTER TABLE "import_runs" ADD COLUMN "source" text DEFAULT 'fixture' NOT NULL;--> statement-breakpoint
ALTER TABLE "import_runs" ADD COLUMN "source_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "import_runs" ADD COLUMN "report" jsonb;