# deploy/northflank/ — HML ATIVO

Ambiente de homologação ativo. Guia completo (passo a passo no painel, domínios,
TLS, envs/secrets, proxy): [`src/backend/docs/northflank-hml.md`](../../src/backend/docs/northflank-hml.md).

- **Imagem**: [`deploy/docker/Dockerfile`](../docker/Dockerfile) (neutra, FrankenPHP
  clássico, single-service SPA + API). Build context = raiz do repo.
- **Recursos** (cabe no Developer Sandbox: 2 Services + 1 Job):
  - **Web Service** — CMD padrão do Dockerfile; porta 8000; health `GET /api/health`; `RUN_MIGRATIONS=true`.
  - **Worker Service** — `php artisan queue:work redis --queue=default --sleep=3 --tries=3 --backoff=10 --max-time=3600 --timeout=120`; desconecta o Postgres entre jobs.
  - **Cron Job** — schedule `0 * * * *`, comando `php artisan schedule:run`.
- **Banco**: Neon via endpoint pooled no runtime; migrations usam o endpoint
  direto por `MIGRATION_DB_HOST`/`MIGRATION_DB_URL`.
- **Estado efêmero**: addon Redis privado/TLS para cache, sessões e filas. O
  Postgres fica reservado aos dados persistentes do produto.
- **Domínio**: wildcard `*.hml.SEUDOMINIO` + wildcard TLS via DCV → assign `*` ao Web Service.
- **TRUSTED_PROXIES=*** mantido (sem CIDRs documentadas); `RequestIp` a validar no
  Northflank real (ver o guia §11) — não alterado por suposição.
