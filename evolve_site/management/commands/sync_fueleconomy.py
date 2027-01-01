import io
from pathlib import Path

import requests
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from evolve_site.models import FuelEconomyVehicle
from workers.epa import DEFAULT_SOURCE_URL, SYNC_FIELDS, parse_vehicle_rows


class Command(BaseCommand):
    help = "Synchronize battery-electric vehicles from FuelEconomy.gov."

    def add_arguments(self, parser):
        parser.add_argument("--source-url", default=DEFAULT_SOURCE_URL)
        parser.add_argument(
            "--file",
            type=Path,
            help="Read a local CSV instead of downloading the official dataset.",
        )
        parser.add_argument(
            "--minimum-records",
            type=int,
            default=100,
            help="Abort before writing if fewer valid EV records are found.",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Validate and compare the dataset without changing the database.",
        )

    def handle(self, *args, **options):
        stream = self._open_stream(options)
        try:
            vehicles, rejected = parse_vehicle_rows(stream)
        except ValueError as exc:
            raise CommandError(str(exc)) from exc
        finally:
            stream.close()

        minimum_records = options["minimum_records"]
        if len(vehicles) < minimum_records:
            raise CommandError(
                f"Import contained {len(vehicles)} valid EV records; "
                f"minimum is {minimum_records}. No database changes were made."
            )

        source_ids = set(vehicles)
        existing = {
            vehicle.fueleconomy_id: vehicle
            for vehicle in FuelEconomyVehicle.objects.filter(
                fueleconomy_id__in=source_ids
            )
        }
        new_ids = source_ids - set(existing)
        changed_ids = set()
        for source_id, vehicle in existing.items():
            values = vehicles[source_id]
            if any(
                getattr(vehicle, field) != values[field]
                for field in SYNC_FIELDS
            ):
                changed_ids.add(source_id)
        unchanged_count = len(existing) - len(changed_ids)
        stale_count = (
            FuelEconomyVehicle.objects.filter(is_active=True)
            .exclude(fueleconomy_id__in=source_ids)
            .count()
        )

        summary = (
            f"{len(new_ids)} new, {len(changed_ids)} updated, "
            f"{unchanged_count} unchanged, {stale_count} deactivated, "
            f"{rejected} rejected"
        )
        if options["dry_run"]:
            self.stdout.write(self.style.WARNING(f"Dry run: {summary}"))
            return

        synced_at = timezone.now()
        new_objects = [
            FuelEconomyVehicle(
                fueleconomy_id=source_id,
                last_synced_at=synced_at,
                **vehicles[source_id],
            )
            for source_id in new_ids
        ]
        changed_objects = []
        for source_id in changed_ids:
            vehicle = existing[source_id]
            for field, value in vehicles[source_id].items():
                setattr(vehicle, field, value)
            vehicle.last_synced_at = synced_at
            changed_objects.append(vehicle)

        with transaction.atomic():
            FuelEconomyVehicle.objects.bulk_create(new_objects, batch_size=500)
            if changed_objects:
                FuelEconomyVehicle.objects.bulk_update(
                    changed_objects,
                    fields=(*SYNC_FIELDS, "last_synced_at"),
                    batch_size=500,
                )
            (
                FuelEconomyVehicle.objects.filter(is_active=True)
                .exclude(fueleconomy_id__in=source_ids)
                .update(is_active=False, last_synced_at=synced_at)
            )
            FuelEconomyVehicle.objects.filter(
                fueleconomy_id__in=source_ids
            ).update(last_synced_at=synced_at)

        self.stdout.write(self.style.SUCCESS(f"FuelEconomy.gov sync complete: {summary}"))

    def _open_stream(self, options):
        local_file = options["file"]
        if local_file:
            try:
                return local_file.open(encoding="utf-8-sig", newline="")
            except OSError as exc:
                raise CommandError(f"Could not read {local_file}: {exc}") from exc

        try:
            response = requests.get(
                options["source_url"],
                headers={"User-Agent": "Evolve EV catalog sync"},
                timeout=(10, 120),
            )
            response.raise_for_status()
        except requests.RequestException as exc:
            raise CommandError(f"FuelEconomy.gov download failed: {exc}") from exc

        try:
            content = response.content.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise CommandError("FuelEconomy.gov CSV was not valid UTF-8.") from exc
        return io.StringIO(content, newline="")
