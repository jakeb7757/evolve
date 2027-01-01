#!/bin/sh
set -eu
cd "$(dirname "$0")"
export STAGE_KEYS="${STAGE_KEYS:-$HOME/.config/evolve-stage}"
compose() {
  docker compose --env-file /dev/null -f compose.yaml "$@"
}
case "${1:-}" in
  init)
    umask 077
    mkdir -p "$(dirname "$STAGE_KEYS")"
    mkdir "$STAGE_KEYS"
    for name in postgres migrator web importer indexer monitor; do
      openssl rand -hex 32 > "$STAGE_KEYS/$name"
    done
    touch "$STAGE_KEYS/nlr"
    # Compose bind-mounts individual files under different container UIDs.
    chmod 444 "$STAGE_KEYS"/*
    ;;
  build) compose build web migrate worker ;;
  prepare)
    compose up -d --wait db
    compose run --rm --no-deps migrate
    ;;
  fixture|vehicles|refresh|dry-run) compose run --rm --no-deps worker importer "$1" ;;
  monitor) compose run --rm --no-deps monitor ;;
  up) compose up -d --wait --wait-timeout 100 web gateway ;;
  stream)
    case "${JETSTREAM_URL:-}" in wss://*) compose up -d indexer ;; *) exit 2 ;; esac ;;
  compose) shift; compose "$@" ;;
  *) echo "Use init, build, prepare, fixture, up, monitor, dry-run, refresh, vehicles, stream or compose" >&2; exit 2 ;;
esac
