CREATE TABLE "hidden_records" (
	"uri" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "public_records" (
	"uri" text PRIMARY KEY NOT NULL,
	"did" text NOT NULL,
	"rev" text NOT NULL,
	"record" jsonb
);
--> statement-breakpoint
CREATE TABLE "public_repos" (
	"did" text PRIMARY KEY NOT NULL,
	"active" boolean NOT NULL,
	"status_time" bigint NOT NULL,
	"snapshot_rev" text
);
--> statement-breakpoint
CREATE TABLE "record_flags" (
	"uri" text NOT NULL,
	"reporter" text NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "record_flags_uri_reporter_pk" PRIMARY KEY("uri","reporter")
);
--> statement-breakpoint
CREATE TABLE "stream_progress" (
	"collection" text PRIMARY KEY NOT NULL,
	"cursor" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "public_records_did" ON "public_records" USING btree ("did");--> statement-breakpoint
CREATE INDEX "flag_rate" ON "record_flags" USING btree ("reporter","created");