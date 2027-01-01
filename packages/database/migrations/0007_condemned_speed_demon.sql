CREATE TABLE "vehicles" (
	"epa_id" integer PRIMARY KEY NOT NULL,
	"model_year" integer NOT NULL,
	"manufacturer" text NOT NULL,
	"model" text NOT NULL,
	"base_model" text NOT NULL,
	"drivetrain" text NOT NULL,
	"epa_range_miles" integer,
	"combined_kwh_per_100_miles" numeric NOT NULL,
	"charge_hours_120v" numeric,
	"charge_hours_240v" numeric,
	"source_created_at" date,
	"source_modified_at" date,
	"is_active" boolean NOT NULL,
	"demo" boolean NOT NULL,
	"last_synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
