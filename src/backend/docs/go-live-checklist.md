# Checklist de Go-Live

Classificação: **[OBR]** obrigatório antes de abrir · **[REC]** recomendado ·
**[FUT]** futuro (não bloqueia). Detalhes: [homologacao.md](homologacao.md) /
[production-runbook.md](production-runbook.md).

> **Como testar cada item (comandos/curl + resultado esperado):**
> [hml-test-plan.md](hml-test-plan.md) — roteiro único de homologação (Fase J.B).

## DNS & SSL
- [ ] **[OBR]** DNS wildcard `*.hml…` + `app.hml` + `admin.hml` apontando para o servidor
- [ ] **[OBR]** Certificado TLS **wildcard** válido (DNS-01) e renovação testada
- [ ] **[OBR]** `TENANT_DOMAIN` configurado (sem domínio hardcoded)
- [ ] **[OBR]** HTTP redireciona para HTTPS; HSTS ativo

## Aplicação / env
- [ ] **[OBR]** `.env` de HML preenchido a partir do `.env.example` (sem segredos no git)
- [ ] **[OBR]** `APP_KEY` gerado; `APP_DEBUG=false`; `APP_ENV=staging`
- [ ] **[OBR]** `TRUSTED_PROXIES` como variável de ambiente real
- [ ] **[OBR]** CORS: origens explícitas (SPA/admin) + padrão dos tenants; nunca `*` com credenciais
- [ ] **[REC]** `LOG_LEVEL=info`, `LOG_STACK=daily`

## Banco
- [ ] **[OBR]** Postgres/Neon acessível com `DB_SSLMODE=require`
- [ ] **[OBR]** `php artisan migrate --force` aplicado (nunca `migrate:fresh`)
- [ ] **[OBR]** `ProductionSeeder` rodado (planos + papéis); **sem** dados fictícios
- [ ] **[OBR]** Super Admin criado via `php artisan platform:create-admin` (senha segura)
- [ ] **[REC]** Índices e limites de conexão/pooling revisados

## Processos
- [ ] **[OBR]** Queue worker supervisionado (systemd) rodando (≥2)
- [ ] **[OBR]** Scheduler (timer/cron) a cada minuto; `ops:status` mostra `scheduler_ok`
- [ ] **[REC]** `failed_jobs` monitorado

## Integrações
- [ ] **[OBR]** Meta: credenciais `META_*` + webhook GET/POST configurado (HMAC)
- [ ] **[OBR]** Templates da Meta aprovados (senão envios ficam `failed`)
- [ ] **[OBR]** Asaas pagamentos (sandbox): chave + webhook `/payments/asaas`
- [ ] **[OBR]** Asaas SaaS billing (sandbox): chave da plataforma + webhook `/saas-billing/asaas`
- [ ] **[REC]** E-mail (SMTP) configurado
- [ ] **[FUT]** Google OAuth no onboarding

## Segurança
- [ ] **[OBR]** Rate limiting ativo (login/otp/availability/booking/webhook)
- [ ] **[OBR]** Security headers presentes nas respostas de API
- [ ] **[OBR]** Isolamento multi-tenant validado (2 tenants, tentativa de vazamento)
- [ ] **[OBR]** Super Admin: `admin.hml` rejeita usuário de tenant e usuário sem role
- [ ] **[OBR]** `DIAGNOSTICS_TOKEN` **removido** após a validação de proxy (endpoint volta a 404)
- [ ] **[REC]** CSP no host do SPA revisada (não quebra assets)

## Verificação
- [ ] **[OBR]** Health `/api/health` e `/api/health/ready` respondem
- [ ] **[OBR]** Suíte automatizada verde (backend + frontend + lint + typecheck)
- [ ] **[OBR]** Smoke tests no ambiente público (E2E principal + pagamento + lembrete)
- [ ] **[REC]** `config:cache` + `route:cache` aplicados e app funcional
- [ ] **[REC]** Backup do banco agendado e **restore testado**

## Observabilidade / operação
- [ ] **[REC]** `ops:status` no monitor (cron/uptime check no `/api/health/ready`)
- [ ] **[REC]** Runbook e rollback conhecidos pelo time
- [ ] **[FUT]** Storage S3 (quando houver upload persistente ou 2+ instâncias)
