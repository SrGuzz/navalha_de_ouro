# Runbook de produção / homologação

Operação do dia a dia. Arquitetura e setup inicial: [homologacao.md](homologacao.md).
Checklist de subida: [go-live-checklist.md](go-live-checklist.md).

Caminhos usados nos exemplos: API em `/var/www/navalha/api`, SPA em
`/var/www/navalha/spa`. Ajuste ao seu ambiente.

---

## Deploy

Script reprodutível: [`deploy/deploy.sh`](../deploy/deploy.sh).

```bash
API_DIR=/var/www/navalha/api SPA_DIR=/var/www/navalha/spa ./deploy/deploy.sh
```
Passos (o script executa em ordem): pull → `composer install --no-dev` →
build do frontend (troca atômica do dir) → `artisan down` → `migrate --force` →
recaches (`config/route/event`) → `queue:restart` → `artisan up` → health check.

Nunca use `migrate:fresh`/`migrate:refresh` fora de desenvolvimento.

## Rollback

Não há rollback automático de migration destrutiva — planeje migrations
aditivas. Quando um deploy quebra:

1. **Código**: `git -C $API_DIR checkout <tag/commit anterior>` e rode os
   recaches (`optimize:clear && config:cache && route:cache`).
2. **Frontend**: restaure o diretório anterior — o deploy guarda `"$SPA_DIR".old`:
   `mv /var/www/navalha/spa /tmp/spa.bad && mv /var/www/navalha/spa.old /var/www/navalha/spa`.
3. **Migrations**: só reverta se a migration for reversível e segura
   (`php artisan migrate:rollback --step=1`). Se apagou/renomeou coluna, prefira
   uma migration de correção "para frente" + restore de backup (ver abaixo).
4. **Workers**: `php artisan queue:restart` após trocar o código.
5. Confirme com `curl -fsS https://app.hml…/api/health/ready` e `php artisan ops:status`.

## Migrations

- Sempre `php artisan migrate --force` (HML/produção).
- Postgres/Neon: exige SSL (`DB_SSLMODE=require`). Rode as migrations a partir de
  um host que alcance o Neon.
- Prefira migrations **aditivas** (nova coluna nullable, backfill, depois tornar
  obrigatória em outro deploy) para permitir rollback de código sem quebrar o
  schema.

## Queue (workers)

- Unit: [`deploy/systemd/navalha-worker@.service`](../deploy/systemd/navalha-worker@.service).
- Iniciar 2 workers: `sudo systemctl enable --now navalha-worker@1 navalha-worker@2`.
- Status/logs: `systemctl status 'navalha-worker@*'` · `journalctl -u 'navalha-worker@*' -f`.
- **Retries**: 3 tentativas com backoff de 10s; depois vai para `failed_jobs`.
- **Timeout**: 120s por job. **Reciclagem**: `--max-time=3600`.
- Restart no deploy: `php artisan queue:restart` (o systemd sobe processo novo).

## Scheduler

- Unit/timer: [`deploy/systemd/navalha-scheduler.{service,timer}`](../deploy/systemd/)
  ou o [cron](../deploy/cron/navalha-scheduler.cron). Roda a cada minuto.
- Verifique heartbeat: `php artisan ops:status` (campo `scheduler_ok`).
- Se `scheduler_ok=FALHA`: confira se o timer/cron está ativo
  (`systemctl status navalha-scheduler.timer`).

## Failed jobs

- Listar: `php artisan queue:failed`.
- Reprocessar um: `php artisan queue:retry <uuid>`; todos: `php artisan queue:retry all`.
- Descartar: `php artisan queue:forget <uuid>` / `php artisan queue:flush`.
- **Seguros para retry** (idempotentes): envios de WhatsApp (dedup por
  `whatsapp_messages`/marca de lembrete), reconciliação de PIX e de faturas SaaS
  (consultam o provider e convergem), lembretes (`appointment_reminders` evita
  duplicação). Confirmação por webhook é a fonte da verdade — retry não marca pago
  indevidamente.
- Monitore o total: `php artisan ops:status` (campo `failed_jobs`).

## Logs

- Não registramos **segredos**: access tokens (cast `encrypted` + `$hidden`),
  senhas (`$hidden`/`hashed`), OTP, API keys, App Secret, dados de cartão.
- Contexto útil disponível para incluir quando aplicável: `tenant_id`,
  `payment_id`/`provider_id`, `job id`. Ao adicionar novos logs, inclua
  `tenant_id` e ids de correlação — nunca o payload de credencial.
- `LOG_LEVEL=info` (ou `warning`) em produção; `LOG_STACK=daily` para rotação.

## Health checks / observabilidade

- Liveness: `GET /api/health` (proxy/monitor). Readiness: `GET /api/health/ready`.
- CLI/monitor: `php artisan ops:status --json` responde: app, banco, cache,
  `queue_pending`, `failed_jobs`, `scheduler_last_run`/`scheduler_ok`,
  `whatsapp_failures_24h`, `payment_failures_24h`. Exit code ≠ 0 = algo crítico.
- "Meta/Asaas falhando?" → `whatsapp_failures_24h` / `payment_failures_24h` e os
  painéis de observabilidade da plataforma (`/api/platform/payments`, WhatsApp).

## Backup e restore

**Banco (Neon/PostgreSQL)** — fonte da verdade:
- Neon oferece branching/PITR; ainda assim mantenha `pg_dump` agendado:
  `pg_dump "$DB_URL" -Fc -f backup-$(date +%F).dump`.
- **Restore**: `pg_restore --clean --if-exists -d "$DB_URL" backup-YYYY-MM-DD.dump`.
  Teste o restore periodicamente num banco descartável — backup não testado não
  é backup.
- Retenção sugerida: diário (7d) + semanal (4–8 semanas).

**Arquivos persistentes**: hoje o disco `local` é **efêmero** (ver Uploads). Se
migrar para S3, o backup/versionamento do bucket cobre os uploads.

## Uploads / storage

- `FILESYSTEM_DISK=local` grava no filesystem da instância: **efêmero** em
  VM/container e **não compartilhado** entre múltiplas instâncias. Hoje o produto
  não persiste uploads críticos de usuário, então isso não bloqueia HML.
- **Limitação documentada**: se passar a aceitar upload de logo/arquivos, ou
  escalar para 2+ instâncias, migre para `s3` (`FILESYSTEM_DISK=s3` + `AWS_*`).
  Não dependa silenciosamente do disco local.

## Incidentes básicos

| Sintoma | Primeiro passo |
|---------|----------------|
| Site fora | `curl .../api/health` e `.../api/health/ready`; `systemctl status nginx` |
| Nada de WhatsApp | worker rodando? `ops:status` → `queue_pending`/`failed_jobs`; templates aprovados? |
| Lembretes não saem | `scheduler_ok`? timer/cron ativo? |
| Pagamento não confirma | webhook Asaas configurado/ativo? `payment_failures_24h`; reconciliação roda? |
| 404 em subdomínio | DNS wildcard + `TENANT_DOMAIN`; Host chega no app (proxy_set_header)? |
| Erro de CORS | origem está em `CORS_ALLOWED_ORIGINS`/padrão de `TENANT_DOMAIN`? |
