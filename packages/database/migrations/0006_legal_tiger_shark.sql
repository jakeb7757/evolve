ALTER TABLE "public_records" ADD COLUMN "created_us" bigint;--> statement-breakpoint
ALTER TABLE "import_runs" ADD COLUMN "leaderboard" jsonb;