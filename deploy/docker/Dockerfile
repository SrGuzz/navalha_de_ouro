# =============================================================================
# Imagem única (web / worker / scheduler) — NEUTRA de plataforma.
# Usada pelo Northflank (HML ativo) e reaproveitável em Koyeb/VM.
# Build context = RAIZ do repositório (enxerga src/backend e src/frontend).
#   Dockerfile path: deploy/docker/Dockerfile ; context: repo root.
#
# ⚠️ NÃO testada em build de container neste ambiente. Espere UMA iteração
#    contra os logs de build da plataforma; me mande o erro e eu ajusto.
#
# FrankenPHP em modo CLÁSSICO (não worker/Octane): o app usa o singleton
# CurrentTenant por requisição. Octane manteria estado entre requests e vazaria
# tenant. Modo clássico processa cada request isolado (como php-fpm).
# =============================================================================

# ---- Stage 1: build do SPA (React/Vite) ------------------------------------
FROM node:22-bookworm-slim AS spa
WORKDIR /spa
COPY src/frontend/package*.json ./
RUN npm ci
COPY src/frontend/ ./
# VITE_API_URL fica VAZIO de propósito: o SPA chama o host atual (subdomínio do
# tenant) via caminho relativo /api. MSW não roda em build de produção.
#
# VITE_TENANT_DOMAIN é o domínio-base da plataforma, EMBUTIDO no build (Vite baka
# import.meta.env em tempo de build). É usado para:
#   - detectar o domínio RAIZ (apex) e exibir a landing da plataforma nele;
#   - montar o sufixo do endereço da barbearia no onboarding.
# Passe no build da plataforma: --build-arg VITE_TENANT_DOMAIN=hml.SEUDOMINIO
# (precisa casar com o TENANT_DOMAIN do backend). Vazio → landing não aparece.
ARG VITE_TENANT_DOMAIN=""
ENV VITE_TENANT_DOMAIN=$VITE_TENANT_DOMAIN
# Firebase Web config também é embutida pelo Vite durante o build. Esses
# valores identificam o app/projeto e são públicos por natureza, mas continuam
# parametrizados para HML e produção poderem usar projetos Firebase distintos.
ARG VITE_FIREBASE_API_KEY=""
ARG VITE_FIREBASE_AUTH_DOMAIN=""
ARG VITE_FIREBASE_PROJECT_ID=""
ARG VITE_FIREBASE_APP_ID=""
ENV VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY
ENV VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN
ENV VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID
ENV VITE_FIREBASE_APP_ID=$VITE_FIREBASE_APP_ID
# Google Maps JavaScript API — só o painel usa ("Marcar no mapa" em Configurações).
# Chave de navegador (pública por natureza), restrita por site e por API no Google
# Cloud; uma por ambiente. Vazios → o painel mostra só a prévia do iframe.
ARG VITE_GOOGLE_MAPS_API_KEY=""
ARG VITE_GOOGLE_MAPS_MAP_ID=""
ENV VITE_GOOGLE_MAPS_API_KEY=$VITE_GOOGLE_MAPS_API_KEY
ENV VITE_GOOGLE_MAPS_MAP_ID=$VITE_GOOGLE_MAPS_MAP_ID
# O argumento explícito também mantém esta etapa fácil de invalidar quando o
# provedor conserva cache de camadas entre builds consecutivos do frontend.
RUN npm run build -- --emptyOutDir   # → /spa/dist

# ---- Stage 2: runtime PHP (FrankenPHP, modo clássico) ----------------------
FROM dunglas/frankenphp:1-php8.4 AS app

# GD valida a decodificação completa das fotos; as demais extensões atendem Postgres/Neon, filas e runtime.
RUN install-php-extensions pdo_pgsql pgsql pcntl intl opcache zip bcmath redis gd

WORKDIR /app
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
COPY deploy/docker/security.ini /usr/local/etc/php/conf.d/zz-security.ini
COPY deploy/docker/Caddyfile /etc/caddy/Caddyfile

# Código do backend + dependências de produção.
COPY src/backend/ /app/
RUN composer install --no-dev --optimize-autoloader --no-interaction --prefer-dist

# Build do SPA vai para public/ (index.html + assets servidos como estáticos;
# rotas do front caem no Route::fallback do Laravel → index.html).
COPY --from=spa /spa/dist/ /app/public/

# Permissões de escrita do Laravel.
RUN chown -R www-data:www-data storage bootstrap/cache

# Entrypoint faz migrate (só no web) + caches, depois executa o CMD do serviço.
COPY deploy/docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

# HTTP puro na :8000 (o edge da plataforma termina o TLS e encaminha em HTTP).
ENV SERVER_NAME=:8000
ENV XDG_CONFIG_HOME=/tmp/caddy/config
ENV XDG_DATA_HOME=/tmp/caddy/data
EXPOSE 8000

ENTRYPOINT ["entrypoint.sh"]
# Runtime sem privilégios: reduz o impacto de uma eventual execução remota.
USER www-data
# CMD padrão = serviço WEB. Worker/Scheduler sobrescrevem o comando na plataforma.
CMD ["frankenphp", "run", "--config", "/etc/caddy/Caddyfile"]
