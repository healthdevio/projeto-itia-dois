#!/bin/sh

set -eu

: "${CORE_PORT:=3000}"

if [ -n "${DATABASE_URL:-}" ]; then
  echo "[entrypoint] esperando o postgres"

  PG_HOST="$(printf '%s' "${DATABASE_URL}" | sed -nE 's|.*@([^:/?]+).*|\1|p')"
  PG_PORT="$(printf '%s' "${DATABASE_URL}" | sed -nE 's|.*@[^:/?]+:([0-9]+).*|\1|p')"
  PG_PORT="${PG_PORT:-5432}"

  ATTEMPTS=0
  until pg_isready -h "${PG_HOST}" -p "${PG_PORT}" -q; do
    ATTEMPTS=$((ATTEMPTS + 1))
    if [ "${ATTEMPTS}" -ge 30 ]; then
      echo "[entrypoint] postgres nao respondeu apos 30 tentativas" >&2
      exit 1
    fi
    sleep 2
  done

  echo "[entrypoint] postgres pronto"
fi

echo "[entrypoint] aplicando migrations do Core"
node dist/apps/chat-back/src/db/migrate.js

echo "[entrypoint] aplicando migrations do Knowledge"
node dist/apps/chat-back/src/db/migrate-knowledge.js

echo "[entrypoint] iniciando o servidor na porta ${CORE_PORT}"
exec node dist/apps/chat-back/src/main.js
