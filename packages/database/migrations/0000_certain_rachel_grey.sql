CREATE EXTENSION IF NOT EXISTS postgis;
--> statement-breakpoint
CREATE TABLE "identity_conflicts" (
	"run_id" integer NOT NULL,
	"namespace" text NOT NULL,
	"external_id" text NOT NULL,
	"reason" text NOT NULL,
	CONSTRAINT "identity_conflicts_run_id_namespace_external_id_pk" PRIMARY KEY("run_id","namespace","external_id")
);
--> statement-breakpoint
CREATE TABLE "import_runs" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "import_runs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"digest" text NOT NULL,
	"data_date" date NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_runs_digest_unique" UNIQUE("digest")
);
--> statement-breakpoint
CREATE TABLE "station_snapshots" (
	"run_id" integer NOT NULL,
	"station_id" uuid NOT NULL,
	"name" text,
	"address" text,
	"network" text NOT NULL,
	"ports" integer NOT NULL,
	"ccs" integer NOT NULL,
	"chademo" integer NOT NULL,
	"j3400" integer NOT NULL,
	"mcs" integer NOT NULL,
	"power" real,
	"location" geometry(Point,4326),
	CONSTRAINT "station_snapshots_run_id_station_id_pk" PRIMARY KEY("run_id","station_id")
);
--> statement-breakpoint
CREATE TABLE "source_ids" (
	"namespace" text NOT NULL,
	"external_id" text NOT NULL,
	"station_id" uuid NOT NULL,
	CONSTRAINT "source_ids_namespace_external_id_pk" PRIMARY KEY("namespace","external_id")
);
--> statement-breakpoint
CREATE TABLE "stations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "identity_conflicts" ADD CONSTRAINT "identity_conflicts_run_id_import_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."import_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_snapshots" ADD CONSTRAINT "station_snapshots_run_id_import_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."import_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "station_snapshots" ADD CONSTRAINT "station_snapshots_station_id_stations_id_fk" FOREIGN KEY ("station_id") REFERENCES "public"."stations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_ids" ADD CONSTRAINT "source_ids_station_id_stations_id_fk" FOREIGN KEY ("station_id") REFERENCES "public"."stations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "location_idx" ON "station_snapshots" USING gist ("location");
