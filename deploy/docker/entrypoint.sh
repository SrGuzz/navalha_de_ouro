#!/bin/sh
# Entrypoint comum aos 3 recursos (web/worker/scheduler). Roda com as ENVs da
# plataforma já injetadas (por isso o config:cache aqui captura a config correta,
# não a do build).
set -e

# Migrations só no serviço WEB (RUN_MIGRATIONS=true) — evita corrida entre
# worker/scheduler. HML roda 1 instância web, então migrar aqui é seguro.
# NUNCA migrate:fresh.
if [ "${RUN_MIGRATIONS:-false}" = "true" ]; then
  echo "[entrypoint] php artisan migrate --force"
  if [ -n "${MIGRATION_DB_URL:-}" ]; then
    DB_URL="${MIGRATION_DB_URL}" php artisan migrate --force
  elif [ -n "${MIGRATION_DB_HOST:-}" ]; then
    DB_HOST="${MIGRATION_DB_HOST}" php artisan migrate --force
  else
    php artisan migrate --force
  fi
fi

# Otimizações (idempotentes). config:cache DEPOIS das envs = valores corretos.
php artisan config:cache
php artisan route:cache
php artisan event:cache

# Executa o comando do recurso (web = frankenphp; worker/scheduler = artisan).
exec "$@"
