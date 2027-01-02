import {
  numeric,
  bigint,
  boolean,
  pgTable,
  jsonb,
  uuid,
  text,
  integer,
  timestamp,
  geometry,
  index,
  primaryKey,
  real,
  date,
} from "drizzle-orm/pg-core";

export const stations = pgTable("stations", {
  id: uuid().defaultRandom().primaryKey(),
});
export const sources = pgTable(
  "source_ids",
  {
    namespace: text().notNull(),
    externalId: text("external_id").notNull(),
    stationId: uuid("station_id")
      .notNull()
      .references(() => stations.id),
  },
  (t) => [
    primaryKey({ columns: [t.namespace, t.externalId] }),
    index("source_station_idx").on(t.stationId),
  ],
);

export const runs = pgTable("import_runs", {
  id: integer().generatedAlwaysAsIdentity().primaryKey(),
  source: text().default("fixture").notNull(),
  updatedAt: timestamp("source_updated_at", { withTimezone: true }),
  report: jsonb(),
  leaderboard: jsonb(),
  digest: text().notNull().unique(),
  dataDate: date("data_date").notNull(),
  importedAt: timestamp("imported_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});
const runId = () =>
  integer("run_id")
    .notNull()
    .references(() => runs.id);
export const conflicts = pgTable(
  "identity_conflicts",
  {
    runId: runId(),
    namespace: text().notNull(),
    externalId: text("external_id").notNull(),
    reason: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.namespace, t.externalId] })],
);
export const snapshots = pgTable(
  "station_snapshots",
  {
    runId: runId(),
    stationId: uuid("station_id")
      .notNull()
      .references(() => stations.id),
    name: text(),
    address: text(),
    city: text(),
    state: text(),
    zip: text(),
    facilityType: text("facility_type"),
    network: text().notNull(),
    ports: integer().notNull(),
    ccs: integer().notNull(),
    chademo: integer().notNull(),
    j3400: integer().notNull(),
    mcs: integer().notNull(),
    power: real(),
    location: geometry({ type: "point", srid: 4326 }),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.stationId] }),
    index("location_idx").using("gist", t.location),
  ],
);

export const accounts = pgTable("accounts", {
  did: text().primaryKey(),
});

export const sessions = pgTable(
  "sessions",
  {
    digest: text().primaryKey(),
    did: text()
      .notNull()
      .references(() => accounts.did),
    expires: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index("session_expiry").on(t.expires)],
);

export const loginStates = pgTable(
  "login_states",
  {
    state: text().primaryKey(),
    browser: text().notNull(),
    payload: jsonb().notNull(),
    expires: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index("login_expiry").on(t.expires)],
);

export const reports = pgTable(
  "private_reports",
  {
    id: uuid().defaultRandom().primaryKey(),
    owner: text()
      .notNull()
      .references(() => accounts.did),
    station: uuid()
      .notNull()
      .references(() => stations.id),
    observed: timestamp({ withTimezone: true }).notNull(),
    outcome: text().notNull(),
    wait: integer(),
    peak: real(),
    price: text(),
    currency: text(),
    unit: text(),
    notes: text(),
  },
  (t) => [index("owner_station_time").on(t.owner, t.station, t.observed)],
);

export const checkins = pgTable("checkins", {
  key: uuid().defaultRandom().primaryKey(),
  owner: text()
    .notNull()
    .references(() => accounts.did),
  station: uuid()
    .notNull()
    .references(() => stations.id),
  report: uuid()
    .unique()
    .references(() => reports.id, { onDelete: "set null" }),
  uri: text().unique().notNull(),
  cid: text(),
  record: jsonb().notNull(),
  pending: text(),
  revision: integer().default(0).notNull(),
});

export const streamProgress = pgTable("stream_progress", {
  collection: text().primaryKey(),
  cursor: bigint("cursor", { mode: "number" }).notNull(),
});

export const publicRepos = pgTable("public_repos", {
  did: text().primaryKey(),
  active: boolean().notNull(),
  statusTime: bigint("status_time", { mode: "number" }).notNull(),
  snapshotRev: text("snapshot_rev"),
});

export const publicRecords = pgTable(
  "public_records",
  {
    uri: text().primaryKey(),
    did: text().notNull(),
    rev: text().notNull(),
    createdUs: bigint("created_us", { mode: "number" }),
    record: jsonb(),
  },
  (t) => [index("public_records_did").on(t.did)],
);

export const hiddenRecords = pgTable("hidden_records", {
  uri: text().primaryKey(),
});

export const recordFlags = pgTable(
  "record_flags",
  {
    uri: text().notNull(),
    reporter: text().notNull(),
    created: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.uri, t.reporter] }),
    index("flag_rate").on(t.reporter, t.created),
  ],
);

export const vehicles = pgTable("vehicles", {
  epaId: integer("epa_id").primaryKey(),
  year: integer("model_year").notNull(),
  manufacturer: text().notNull(),
  model: text().notNull(),
  baseModel: text("base_model").notNull(),
  drivetrain: text().notNull(),
  range: integer("epa_range_miles"),
  efficiency: numeric("combined_kwh_per_100_miles").notNull(),
  hours120: numeric("charge_hours_120v"),
  hours240: numeric("charge_hours_240v"),
  created: date("source_created_at"),
  modified: date("source_modified_at"),
  active: boolean("is_active").notNull(),
  demo: boolean().notNull(),
  synced: timestamp("last_synced_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});
