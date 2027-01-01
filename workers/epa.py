import csv
from datetime import datetime
from decimal import Decimal, InvalidOperation


DEFAULT_SOURCE_URL = "https://www.fueleconomy.gov/feg/epadata/vehicles.csv"
REQUIRED_COLUMNS = {
    "id",
    "year",
    "make",
    "model",
    "atvType",
    "fuelType1",
    "combE",
}
SYNC_FIELDS = (
    "model_year",
    "manufacturer",
    "model",
    "base_model",
    "drivetrain",
    "epa_range_miles",
    "combined_kwh_per_100_miles",
    "charge_hours_120v",
    "charge_hours_240v",
    "source_created_at",
    "source_modified_at",
    "is_active",
)


def optional_decimal(value):
    value = (value or "").strip()
    if not value:
        return None
    try:
        number = Decimal(value)
        if number.is_finite() and 0 <= number <= 2147483647:
            return number.quantize(Decimal("0.01"))
    except InvalidOperation:
        return None
    return None


def optional_positive_integer(value):
    number = optional_decimal(value)
    if number is None or number <= 0:
        return None
    return int(number)


def optional_date(value):
    value = (value or "").strip()
    if not value:
        return None

    for date_format in ("%Y-%m-%d", "%m/%d/%Y"):
        try:
            return datetime.strptime(value, date_format).date()
        except ValueError:
            pass

    # FuelEconomy.gov CSV dates commonly look like:
    # "Tue Jan 01 00:00:00 EST 2013".
    parts = value.split()
    if len(parts) >= 4:
        shortened = " ".join((parts[0], parts[1], parts[2], parts[-1]))
        try:
            return datetime.strptime(shortened, "%a %b %d %Y").date()
        except ValueError:
            pass
    return None


def is_battery_electric(row):
    return (
        (row.get("atvType") or "").strip().upper() == "EV"
        or (row.get("fuelType1") or "").strip().lower() == "electricity"
    )


def parse_vehicle_rows(stream):
    reader = csv.DictReader(stream)
    fieldnames = set(reader.fieldnames or [])
    missing_columns = sorted(REQUIRED_COLUMNS - fieldnames)
    if missing_columns:
        raise ValueError(
            "FuelEconomy.gov CSV is missing required columns: "
            + ", ".join(missing_columns)
        )

    vehicles = {}
    rejected = 0
    for row in reader:
        if not is_battery_electric(row):
            continue

        try:
            source_id = int((row.get("id") or "").strip())
            model_year = int((row.get("year") or "").strip())
            manufacturer = (row.get("make") or "").strip()
            model = (row.get("model") or "").strip()
            combined_efficiency = optional_decimal(row.get("combE"))
        except (TypeError, ValueError):
            rejected += 1
            continue

        if (
            not 0 < source_id <= 2147483647
            or not 0 < model_year <= 2147483647
            or not manufacturer
            or not model
            or combined_efficiency is None
            or combined_efficiency <= 0
        ):
            rejected += 1
            continue

        vehicles[source_id] = {
            "model_year": model_year,
            "manufacturer": manufacturer,
            "model": model,
            "base_model": (row.get("baseModel") or row.get("basemodel") or "").strip(),
            "drivetrain": (row.get("drive") or "").strip(),
            "epa_range_miles": optional_positive_integer(row.get("range")),
            "combined_kwh_per_100_miles": combined_efficiency,
            "charge_hours_120v": optional_decimal(row.get("charge120")),
            "charge_hours_240v": optional_decimal(row.get("charge240")),
            "source_created_at": optional_date(row.get("createdOn")),
            "source_modified_at": optional_date(row.get("modifiedOn")),
            "is_active": True,
        }
    return vehicles, rejected
