CREATE TABLE "checkins" (
	"key" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner" text NOT NULL,
	"station" uuid NOT NULL,
	"report" uuid,
	"uri" text NOT NULL,
	"cid" text,
	"record" jsonb NOT NULL,
	"pending" text,
	"revision" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "checkins_report_unique" UNIQUE("report"),
	CONSTRAINT "checkins_uri_unique" UNIQUE("uri")
);
--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_owner_accounts_did_fk" FOREIGN KEY ("owner") REFERENCES "public"."accounts"("did") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_station_stations_id_fk" FOREIGN KEY ("station") REFERENCES "public"."stations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_report_private_reports_id_fk" FOREIGN KEY ("report") REFERENCES "public"."private_reports"("id") ON DELETE set null ON UPDATE no action;