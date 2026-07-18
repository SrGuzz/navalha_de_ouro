#!/usr/bin/env bash
set -e

cd /var/www/html

echo "→ Aguardando o PostgreSQL em ${DB_HOST}:${DB_PORT}..."
until php -r "try { new PDO('pgsql:host='.getenv('DB_HOST').';port='.getenv('DB_PORT').';dbname='.getenv('DB_DATABASE'), getenv('DB_USERNAME'), getenv('DB_PASSWORD')); } catch (Throwable \$e) { exit(1); }" 2>/dev/null; do
  sleep 2
done
echo "→ PostgreSQL pronto."

# Dependências (caso o volume não tenha vendor/)
if [ ! -d vendor ]; then
  echo "→ Instalando dependências do Composer..."
  composer install --no-interaction --optimize-autoloader
fi

# Chave da aplicação (idempotente)
if ! grep -q "^APP_KEY=base64:" .env 2>/dev/null; then
  php artisan key:generate --force
fi

echo "→ Limpando cache de config..."
php artisan config:clear

echo "→ Rodando migrations..."
php artisan migrate --force

echo "→ Populando dados de seed (idempotente)..."
php artisan db:seed --force

echo "→ Subindo a API em http://0.0.0.0:8000"
exec php artisan serve --host=0.0.0.0 --port=8000
