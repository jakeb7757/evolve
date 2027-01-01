import schema from "./checkin.json" with { type: "json" };
export const collection = schema.id;
export type RecordData = {
  $type: string;
  version: number;
  source: string;
  externalId: string;
  outcome: string;
  waitMinutes?: number;
};

// Build the wire object from an allowlist, even when passed a full private report.
export function preview(
  station: { source: string; externalId: string },
  report: { outcome: string; wait?: number | null },
  includeWait: boolean,
): RecordData {
  const { source, externalId } = station;
  const { outcome, wait } = report;
  const fields = schema.defs.main.record.properties;
  if (
    !fields.source.enum.includes(source) ||
    !externalId ||
    externalId.length > fields.externalId.maxLength ||
    !fields.outcome.enum.includes(outcome)
  )
    throw Error("Invalid check-in");
  const record: RecordData = {
    $type: collection,
    version: fields.version.const,
    source,
    externalId,
    outcome,
  };
  if (includeWait && wait != null) {
    if (
      !Number.isInteger(wait) ||
      wait < 0 ||
      wait > fields.waitMinutes.maximum
    )
      throw Error("Invalid wait");
    record.waitMinutes = wait;
  }
  return record;
}
