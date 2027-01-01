"""Run from repository root with python -m infrastructure.rehearse after npm run build."""
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import time
from contextlib import contextmanager
from urllib.error import HTTPError
from urllib.request import urlopen
from unittest.mock import patch

import psycopg


def run(*args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def wait(probe):
    for _ in range(120):
        try:
            if probe():
                return
        except (OSError, psycopg.OperationalError):
            pass
        time.sleep(.5)
    raise TimeoutError("Readiness check failed")


@contextmanager
def database():
    password = secrets.token_hex(16)
    container = run("docker", "run", "--rm", "-d", "--platform", "linux/amd64",
                    "-p", "127.0.0.1::5432", "-e", "POSTGRES_DB=evolve_v2",
                    "-e", "POSTGRES_PASSWORD=" + password, "postgis/postgis:17-3.5",
                    stdout=subprocess.PIPE, text=True).stdout.strip()
    try:
        def url(role="postgres", name="evolve_v2"):
            # Docker can assign a different published port on restart.
            port = run("docker", "port", container, "5432/tcp",
                       stdout=subprocess.PIPE, text=True).stdout.strip().split(":")[-1]
            return f"postgresql://{role}:{password}@127.0.0.1:{port}/{name}"

        wait(lambda: docker_ready(url()))
        yield container, url, password
    finally:
        run("docker", "stop", container, stdout=subprocess.DEVNULL)


@contextmanager
def web(env):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = str(sock.getsockname()[1])
    base = "http://127.0.0.1:" + port
    with subprocess.Popen(["node", "apps/web/build"], env=dict(
            env, HOST="127.0.0.1", PORT=port, ORIGIN=base, EVOLVE_AUTH_ORIGIN=base)) as child:
        try:
            wait(lambda: urlopen(base + "/health", timeout=3).read() == b"ready")
            yield base
        finally:
            child.terminate()
            try:
                child.wait(timeout=15)
            except subprocess.TimeoutExpired:
                child.kill()
                raise


def search(base):
    endpoint = base + "/api/stations?bbox=-98,35,-97,36&q=Alpha"
    start = time.monotonic()
    for _ in range(10):
        body = urlopen(endpoint, timeout=5).read()
        station, = json.loads(body)["features"]
        assert station["properties"]["externalId"] == "1001"
    print(f"10 searches, {len(body)} bytes last response, {(time.monotonic()-start)*100:.1f} ms mean")
    return station["id"]


def legacy(db):
    # Use real Django models, but never open the developer's SQLite file.
    import django
    from django.conf import settings
    from django.core.management import call_command
    from django.test import Client

    os.environ.update(DJANGO_SETTINGS_MODULE="evolve.settings.local", SECRET_KEY="synthetic",
                      NLR_API_KEY="", NREL_API_KEY="")
    with patch("dotenv.load_dotenv"):
        settings.DATABASES["default"]["NAME"] = ":memory:"
    django.setup()
    from evolve_site.models import StationStatus, FuelEconomyVehicle
    call_command("migrate", verbosity=0)
    for key in ("1001", "1001", "1002", "retired"):
        StationStatus.objects.create(nrel_station_id=key, status="Working")
    FuelEconomyVehicle.objects.create(fueleconomy_id=50001, model_year=2026,
                                     manufacturer="Example Motors", model="Long Range",
                                     combined_kwh_per_100_miles=30)
    client = Client(HTTP_HOST="localhost")
    assert client.get("/calculator/").status_code == 200
    # Only crosswalk source keys. Never copy the statuses or infer account ownership.
    keys = list(StationStatus.objects.order_by("pk").values_list("nrel_station_id", flat=True))
    rows = db.execute("""
        SELECT key, station_id FROM unnest(%s::text[]) AS old(key)
        LEFT JOIN source_ids ON namespace='fixture' AND external_id=key
    """, (keys,)).fetchall()
    mapped = {key: station for key, station in rows if station}
    assert len(rows) == len(keys) == 4 and set(mapped) == {"1001", "1002"}
    assert len(set(mapped.values())) == 2
    assert [key for key, station in rows if not station] == ["retired"]
    ids = list(FuelEconomyVehicle.objects.values_list("fueleconomy_id", flat=True))
    assert db.execute("SELECT count(*) FROM vehicles WHERE epa_id=ANY(%s)", (ids,)).fetchone() == (1,)
    assert db.execute("SELECT count(*) FROM vehicles").fetchone() == (3,)
    for table in ("private_reports", "checkins", "public_records"):
        assert db.execute(f"SELECT count(*) FROM {table}").fetchone() == (0,)
    print("Legacy: 3/4 matched, one retired, EPA 1 retained + 2 new, no reports copied")

    def rollback():
        assert client.get("/calculator/").status_code == 200
        assert list(StationStatus.objects.order_by("pk").values_list("nrel_station_id", flat=True)) == keys
        print("Django fallback served calculator with intact legacy statuses")

    return rollback, str(mapped["1001"])


def main(container, url, password):
    def env(role="postgres", name="evolve_v2"):
        clean = {k: v for k, v in os.environ.items()
                 if not k.endswith("SCREENSHOTS") and not k.startswith(("EVOLVE_", "NLR_", "NREL_"))}
        return dict(clean, EVOLVE_V2_DATABASE_URL=url(role, name), EVOLVE_TEST_CHECKINS="0")

    def docker(*args, **kwargs):
        return run("docker", "exec", "-i", container, *args, **kwargs)

    run("npm", "run", "migrate", env=env())
    with psycopg.connect(url(), autocommit=True) as db:
        db.execute(Path("infrastructure/roles.sql").read_text())
        for role in ("evolve_import", "evolve_index", "evolve_web", "evolve_monitor"):
            db.execute(f"ALTER ROLE {role} LOGIN PASSWORD '{password}'")
        for role in ("evolve_import", "evolve_index", "evolve_monitor"):
            assert not db.execute("SELECT has_table_privilege(%s,'private_reports','SELECT')",
                                  (role,)).fetchone()[0]
        for job in (["workers.load"], ["workers.vehicles", "--fixture"]):
            start = time.monotonic()
            run(sys.executable, "-m", *job, env=env("evolve_import"))
            print(job[0], round(time.monotonic()-start, 2), "seconds")
        rollback, station = legacy(db)
        run(sys.executable, "-m", "unittest", "workers.integration", "workers.test_scoring",
            "workers.test_vehicles", env=env())
        with web(env("evolve_web")) as base:
            assert search(base) == station
            db.execute("UPDATE vehicles SET is_active=false")
            try:
                urlopen(base + "/health", timeout=3)
                raise AssertionError("Empty vehicle catalog reported ready")
            except HTTPError as error:
                assert error.code == 503 and error.read() == b"unavailable"
            db.execute("UPDATE vehicles SET is_active=true")
            run("npm", "test", env=dict(env(), TEST_URL=base))
        run("node", "--test", "tests/private/limits.mjs")
        for enabled in ("0", "1"):
            run("node", "tests/private/run.mjs", env=dict(env("evolve_web"), EVOLVE_TEST_CHECKINS=enabled))
        run("node", "infrastructure/pulse.mjs", env=env("evolve_index"))
        monitor = subprocess.run(["node", "infrastructure/monitor.mjs"], env=env("evolve_monitor"),
                                 stdout=subprocess.PIPE, text=True)
        print(monitor.stdout)
        assert monitor.returncode == 1 and json.loads(monitor.stdout)["alerts"] == ["import_seconds", "catalog_days"]
        db.execute("INSERT INTO accounts VALUES ('synthetic')")
        db.execute("""INSERT INTO private_reports(owner, station, observed, outcome, notes)
                      VALUES ('synthetic', %s, now(), 'busy', 'restore sentinel')""", (station,))
        print("Database bytes", db.execute("SELECT pg_database_size(current_database())").fetchone()[0])
        dump = docker("pg_dump", "-U", "postgres", "-Fc", "evolve_v2", stdout=subprocess.PIPE).stdout
        print("Archive bytes", len(dump))
        db.execute("CREATE DATABASE recovered TEMPLATE template0")
        db.execute("UPDATE private_reports SET notes='later write' WHERE owner='synthetic'")
    start = time.monotonic()
    docker("pg_restore", "-U", "postgres", "-e", "-d", "recovered", input=dump)
    print("Restore seconds", round(time.monotonic()-start, 2))
    run("docker", "restart", container, stdout=subprocess.DEVNULL)
    wait(lambda: docker_ready(url()))
    for name, note in (("evolve_v2", "later write"), ("recovered", "restore sentinel")):
        with psycopg.connect(url("evolve_web", name)) as db:
            assert db.execute("SELECT notes FROM private_reports WHERE owner='synthetic'").fetchall() == [(note,)]
        with web(env("evolve_web", name)) as base:
            assert search(base) == station
        run("node", "infrastructure/pulse.mjs", "--resume", env=env("evolve_index", name))
    rollback()


def docker_ready(url):
    with psycopg.connect(url, connect_timeout=2):
        return True


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Assertions required")
    with database() as instance:
        main(*instance)
