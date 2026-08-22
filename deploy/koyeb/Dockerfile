# =============================================================================
# Koyeb — imagem única para os 3 serviços (web / worker / scheduler).
# Build context = RAIZ do repositório (enxerga src/backend e src/frontend).
#   Koyeb → Dockerfile location: deploy/koyeb/Dockerfile ; context: repo root.
#
# ⚠️ NÃO testada neste ambiente (não há build de container aqui). Espere UMA
#    iteração contra os logs de build do Koyeb; me mande o erro e eu ajusto.
#
# Por que FrankenPHP em modo CLÁSSICO (não worker/Octane): o app usa o singleton
# CurrentTenant por requisição. Octane/worker mantém estado entre requests e
# vazaria tenant. Modo clássico processa cada request isolado (como php-fpm).
# =============================================================================

# ---- Stage 1: build do SPA (React/Vite) ------------------------------------
FROM node:22-bookworm-slim AS spa
WORKDIR /spa
COPY src/frontend/package*.json ./
RUN npm ci
COPY src/frontend/ ./
# VITE_API_URL fica VAZIO de propósito: o SPA chama o host atual (subdomínio do
# tenant) via caminho relativo /api. MSW não roda em build de produção.
RUN npm run build   # → /spa/dist

# ---- Stage 2: runtime PHP (FrankenPHP, modo clássico) ----------------------
FROM dunglas/frankenphp:1-php8.3 AS app

# Extensões PHP necessárias (Postgres/Neon, filas, i18n, performance).
RUN install-php-extensions pdo_pgsql pgsql pcntl intl opcache zip bcmath

WORKDIR /app
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

# Código do backend + dependências de produção.
COPY src/backend/ /app/
RUN composer install --no-dev --optimize-autoloader --no-interaction --prefer-dist

# Build do SPA vai para public/ (index.html + assets servidos como estáticos;
# rotas do front caem no Route::fallback do Laravel → index.html).
COPY --from=spa /spa/dist/ /app/public/

# Permissões de escrita do Laravel.
RUN chown -R www-data:www-data storage bootstrap/cache

# Entrypoint faz migrate (só no web) + caches, depois executa o CMD do serviço.
COPY deploy/koyeb/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

# HTTP puro na :8000 (o edge do Koyeb termina o TLS e encaminha em HTTP).
ENV SERVER_NAME=:8000
EXPOSE 8000

ENTRYPOINT ["entrypoint.sh"]
# CMD padrão = serviço WEB. Worker/Scheduler sobrescrevem o comando no Koyeb.
CMD ["frankenphp", "php-server", "--listen", ":8000", "--root", "public/"]
