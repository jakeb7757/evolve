# Single-host staging

Use a dedicated Docker host with Compose 2.20.2 or newer, BuildKit, OpenSSL and linux/amd64 support for PostGIS. The default project is `evolve-stage`. Only Nginx publishes a port, on loopback. Keep this host private. Use synthetic accounts only. No DNS, TLS, production deployment, public check-in writes or paid services are configured.

## Try a disposable installation

From the repository root, run `python3 infrastructure/staging/smoke.py` with Python 3.12. CI runs the same command. It builds images, migrates and seeds twice, verifies an expected freshness alert, tests the indexer login and private report restrictions, restarts the web service, and checks search, ingress throttling and log redaction. It removes its random test project and volume. No live API credentials are needed.

## Keep a staging installation

Use the same project, secret path and port in every shell. Record the Git revision and image tag for rollback. Start from a clean checkout.

```sh
stage=infrastructure/staging/stage.sh
export STAGE_TAG=$(git rev-parse --short=12 HEAD)
export STAGE_KEYS="$HOME/.config/evolve-stage"
export STAGE_PORT=18080
export COMPOSE_PROJECT_NAME=evolve-stage
$stage init
$stage build
$stage prepare
$stage fixture
$stage up
curl -fsS "http://127.0.0.1:$STAGE_PORT/health"
```

Open [the map](http://127.0.0.1:18080/) and search for Alpha Plaza. Use `$stage compose ps` and `$stage compose logs --tail 50 gateway web` to investigate failures. Use `$stage compose --profile stream down` to stop the stack and keep the database. Use `$stage up` to resume. Do not use the root development Compose file for this stack.

- Run `init` once. It refuses to overwrite an existing directory. Keep the absolute secret path outside the repository, on a private filesystem. The directory is mode 0700. Files are readable by the different container UIDs because Compose mounts individual local files. Protect the directory, Docker access and encrypted backups together. Compose secrets here are local files, without managed rotation.
- `prepare` starts PostGIS and runs the privileged one-shot setup. Drizzle uses a dedicated migration owner. The bootstrap grants separate logins the roles from [roles.sql](../../infrastructure/roles.sql) on first installation. Review grants on each schema change. Existing logins are never reset. Rotate database passwords and matching files together during maintenance and recreate containers. Never connect to a shared cluster.
- `fixture` runs only synthetic imports. Repeating it is safe on a fixture project. Keep live and fixture projects separate. Web startup waits for mapped stations and active vehicles.
- Gateway logs contain status and duration only. Nginx replaces the client address header and limits each peer to 20 requests/s with a burst of 40, and the host to 100/s with a burst of 100. Loopback clients may share a peer. Revisit trusted addresses and rates before adding an external proxy. HTTP on loopback cannot validate production HTTPS OAuth.
- DB and worker memory limits are 1 GiB each, gateway 128 MiB and other services 512 MiB each. These are starting budgets. Measure under representative load. Long-running services restart on exit unless explicitly stopped. Unhealthy probes alone do not trigger Docker restarts. Probe the gateway externally and investigate repeated failures.

## Authorized live staging only

Use a fresh project, for example `evolve-stage-live`, a new secret directory and an unused port. Run through `prepare` above, skipping `fixture`. Provision the NLR key as a single line in `$STAGE_KEYS/nlr` using a secret manager. Preserve the private parent directory and read access for the worker UID. Never put the key in shell arguments or Git.

1. Run `$stage dry-run` and review the [coverage and validation rules](README.md). After approval run `$stage refresh`, `$stage vehicles`, then `$stage up`.
2. Set `JETSTREAM_URL` to an approved public wss endpoint without credentials. Run `$stage stream` to start the continuous follower. Verify checkpoints and reconcile gaps per the [indexer instructions](README.md). Publishing remains disabled.
3. Adapt [crontab.example](../../infrastructure/staging/crontab.example) to the host paths, tag, project and UTC clock. Install under the staging operator only after authorizing live imports. It schedules daily NLR refresh, weekly EPA sync and a minute-by-minute monitor. Capture exit status and route failures to an operator. No schedule or notification destination is installed automatically.
4. `$stage monitor` prints ages and alerts. Exit 1 means stale or missing data, expected on fixtures. Exit 2 from the monitor means a query failure. Investigate two missed or failed probes, check job exits and confirm the stream is active. See [thresholds and launch gates](release.md).

## Deploy and roll back

Pause scheduled jobs and stop the follower if enabled. Freeze writes and verify an encrypted backup and restore per the [release runbook](release.md). Keep the previous checkout, configuration, secrets and locally tagged images. Build the new revision under a new `STAGE_TAG`. Stop gateway and web before incompatible migrations. Run `$stage prepare`, then `$stage up`. Check health, search, private isolation and data freshness before restarting the follower and schedules with the matching tag.

For a compatible rollback, stop jobs and follower again, return to the previous checkout and tag with the same project, port and secret directory, and run `$stage up`. Recreate the gateway with `$stage compose up -d --force-recreate gateway` if its bind-mounted configuration changed. Confirm health and station IDs before resuming. This changes app images only. For incompatible schema changes or lost writes, keep writes closed, preserve the current database and restore separately for reconciliation. Never roll back by deleting the volume. This exercise does not switch production traffic or test the separate Django deployment.
