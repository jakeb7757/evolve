CREATE TABLE "accounts" (
	"did" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "login_states" (
	"state" text PRIMARY KEY NOT NULL,
	"browser" text NOT NULL,
	"payload" jsonb NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "private_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner" text NOT NULL,
	"station" uuid NOT NULL,
	"observed" timestamp with time zone NOT NULL,
	"outcome" text NOT NULL,
	"wait" integer,
	"peak" real,
	"price" text,
	"currency" text,
	"unit" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"digest" text PRIMARY KEY NOT NULL,
	"did" text NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "private_reports" ADD CONSTRAINT "private_reports_owner_accounts_did_fk" FOREIGN KEY ("owner") REFERENCES "public"."accounts"("did") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private_reports" ADD CONSTRAINT "private_reports_station_stations_id_fk" FOREIGN KEY ("station") REFERENCES "public"."stations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_did_accounts_did_fk" FOREIGN KEY ("did") REFERENCES "public"."accounts"("did") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "login_expiry" ON "login_states" USING btree ("expires");--> statement-breakpoint
CREATE INDEX "owner_station_time" ON "private_reports" USING btree ("owner","station","observed");--> statement-breakpoint
CREATE INDEX "session_expiry" ON "sessions" USING btree ("expires");