"""Exercise only a fresh, randomly named Compose project with disposable data."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import tempfile
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def smoke(directory):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    project = "evolve-smoke-" + secrets.token_hex(6)
    env = dict(os.environ, COMPOSE_PROJECT_NAME=project, STAGE_PORT=str(port),
               STAGE_KEYS=str(Path(directory) / "keys"), STAGE_TAG="test", JETSTREAM_URL="")
    url = f"http://127.0.0.1:{port}"

    def run(*args, expected=0):
        result = subprocess.run([Path(__file__).with_name("stage.sh"), *args],
                                env=env, text=True, stdout=subprocess.PIPE)
        if result.returncode != expected:
            raise RuntimeError(f"Unexpected status for {args[0]}: {result.returncode}")
        return result.stdout

    def station():
        with urlopen(url + "/api/stations?bbox=-98,35,-97,36&q=Alpha", timeout=5) as response:
            feature, = json.load(response)["features"]
            assert feature["properties"]["externalId"] == "1001"
            return feature["id"]

    def probe(i):
        try:
            req = Request(url + "/health?token=redaction-sentinel",
                          headers={"X-Real-IP": f"192.0.2.{i}"})
            with urlopen(req, timeout=10) as response:
                return response.status
        except HTTPError as error:
            return error.code

    run("init")
    try:
        run("build")
        for _ in range(2):
            run("prepare")
            run("fixture")
        run("up")
        before = station()
        assert json.loads(run("monitor", expected=1))["alerts"] == [
            "import_seconds", "catalog_days", "cursor_seconds"]
        # The real image and indexer login can read checkpoints without live traffic.
        run("compose", "run", "--rm", "--no-deps", "--entrypoint", "node", "indexer",
            "--input-type=module", "-e", """
            import { readFileSync } from 'node:fs';
            import postgres from 'postgres';
            import { subscription } from './apps/indexer/index.ts';
            const db = postgres({host:'db',database:'evolve_stage',user:'indexer',
              password:readFileSync('/run/secrets/indexer','utf8').trim()});
            await subscription(db,'wss://example.invalid');
            const [row] = await db`select bool_or(has_table_privilege(rolname,
              'private_reports','SELECT')) as exposed from pg_roles
              where rolname in ('indexer','importer','monitor')`;
            await db.end();
            if (row.exposed !== false) process.exit(1);
            """)
        run("compose", "restart", "web")
        run("up")
        assert station() == before
        # A burst of cold browser loads must leave room for API calls.
        with urlopen(url, timeout=5) as response:
            chunks = re.findall(r"_app/immutable/entry/[\w.-]+\.js", response.read().decode())
        assert chunks

        def asset(i):
            with urlopen(url + "/" + chunks[i % len(chunks)], timeout=10) as response:
                return response.status

        with ThreadPoolExecutor(max_workers=16) as pool:
            assert set(pool.map(asset, range(64))) == {200}
            assert probe(1) == 200
            time.sleep(1)  # Refill the shared gateway budget before throttling.
            statuses = set(pool.map(probe, range(100)))
        assert statuses == {200, 429}, statuses
        time.sleep(3)
        assert probe(1) == 200
        assert "redaction-sentinel" not in run("compose", "logs", "gateway", "web")
        print("Staging smoke passed")
    finally:
        run("compose", "--profile", "*", "down", "--volumes", "--rmi", "local")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        smoke(directory)
