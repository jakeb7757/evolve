#!/bin/sh
set -eu
role=$1
shift
password=$(cat "/run/secrets/$role")
export EVOLVE_V2_DATABASE_URL="postgresql://$role:$password@db/evolve_stage"
case "$role" in
  web) exec node apps/web/build ;;
  indexer) exec node apps/indexer/main.ts follow "${JETSTREAM_URL:?Set a secure stream URL}" ;;
  monitor) exec node infrastructure/monitor.mjs ;;
  importer)
    case "$1" in
      fixture) python -m workers.load && exec python -m workers.vehicles --fixture ;;
      vehicles) exec python -m workers.vehicles ;;
      refresh|dry-run)
        key=$(cat /run/secrets/nlr)
        export NLR_API_KEY="$key"
        if [ "$1" = dry-run ]; then exec python -m workers.refresh --dry-run; fi
        exec python -m workers.refresh ;;
      *) exit 2 ;;
    esac ;;
  *) exit 2 ;;
esac
