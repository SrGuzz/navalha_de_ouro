#!/usr/bin/env bash
# =============================================================================
# Deploy reprodutível — Navalha de Ouro (HML/produção)
# -----------------------------------------------------------------------------
# Idempotente e à prova de "sequência que só existe na cabeça do dev".
# NÃO roda migrate:fresh. NÃO cria dados fictícios. Rollback: docs/production-runbook.md.
#
#   API_DIR=/var/www/navalha/api SPA_DIR=/var/www/navalha/spa ./deploy.sh
# =============================================================================
set -euo pipefail

API_DIR="${API_DIR:-/var/www/navalha/api}"
SPA_DIR="${SPA_DIR:-/var/www/navalha/spa}"
FRONTEND_SRC="${FRONTEND_SRC:-$API_DIR/../frontend}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8000/api/health/ready}"

echo "==> 1/8 Git pull"
git -C "$API_DIR" pull --ff-only

echo "==> 2/8 Dependências PHP (sem dev, otimizado)"
cd "$API_DIR"
composer install --no-dev --optimize-autoloader --no-interaction

echo "==> 3/8 Build do frontend"
cd "$FRONTEND_SRC"
npm ci
npm run build
rm -rf "$SPA_DIR".new && cp -r dist "$SPA_DIR".new
# Troca atômica do diretório do SPA.
rm -rf "$SPA_DIR".old 2>/dev/null || true
[ -d "$SPA_DIR" ] && mv "$SPA_DIR" "$SPA_DIR".old
mv "$SPA_DIR".new "$SPA_DIR"

echo "==> 4/8 Modo manutenção (janela curta durante migrations)"
cd "$API_DIR"
php artisan down --render="errors::503" --retry=15 || true

echo "==> 5/8 Migrations (nunca migrate:fresh em HML/produção)"
php artisan migrate --force

echo "==> 6/8 Recaches (config/route/view/event)"
php artisan optimize:clear
php artisan config:cache
php artisan route:cache
php artisan event:cache

echo "==> 7/8 Reinicia workers e sai da manutenção"
php artisan queue:restart
php artisan up

echo "==> 8/8 Health check"
if curl -fsS "$HEALTH_URL" >/dev/null; then
    echo "OK: readiness respondeu."
else
    echo "FALHA: readiness não respondeu — verifique docs/production-runbook.md" >&2
    exit 1
fi

echo "==> Deploy concluído."
