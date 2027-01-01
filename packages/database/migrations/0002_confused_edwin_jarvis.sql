ALTER TABLE "station_snapshots" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "station_snapshots" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "station_snapshots" ADD COLUMN "zip" text;--> statement-breakpoint
CREATE INDEX "source_station_idx" ON "source_ids" USING btree ("station_id");