#!/usr/bin/env bash
set -e

cd /var/www/html

# Arquivo .env (o .env é gitignored). No primeiro boot criamos a partir do
# template do Docker (.env.docker), que já aponta o banco para o Postgres do
# compose — o `php artisan serve` relê o .env por requisição e não repassa as
# DB_* do ambiente ao worker HTTP, então o .env precisa ser autossuficiente.
if [ ! -f .env ]; then
  if [ -f .env.docker ]; then
    echo "→ Criando .env a partir de .env.docker..."
    cp .env.docker .env
  else
    echo "→ Criando .env a partir de .env.example..."
    cp .env.example .env
  fi
fi

# O compose já espera o healthcheck do banco (depends_on: service_healthy);
# esta checagem TCP é só uma rede de segurança e não depende de env vars —
# host/porta são constantes da topologia do compose (serviço `db`).
echo "→ Aguardando o PostgreSQL em db:5432..."
until php -r "exit(@fsockopen('db', 5432) ? 0 : 1);" 2>/dev/null; do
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
