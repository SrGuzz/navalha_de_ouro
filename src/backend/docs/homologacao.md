# Homologação integrada (Fase J)

Objetivo: rodar toda a arquitetura já construída **em conjunto**, num ambiente
público o mais próximo de produção, antes de adicionar novas features (cartão,
split, domínio personalizado, Embedded Signup, etc.).

Este documento é a **auditoria de infraestrutura** + o guia de configuração.
Complementos: [production-runbook.md](production-runbook.md) (operação),
[go-live-checklist.md](go-live-checklist.md) (checklist), [deployment.md](deployment.md)
(worker/scheduler/Meta em resumo).

---

## 1. Arquitetura de homologação

```
Internet
  ↓
DNS wildcard  (*.hml.seudominio.com.br → IP do servidor)
  ↓
HTTPS (certificado wildcard TLS)
  ↓
Nginx / reverse proxy   →  repassa Host + X-Forwarded-Proto/For
  ↓                    ┌───────────────────────────────┐
  ├── SPA estático ────┤ build do frontend (dist/)      │
  └── /api/* ──────────┤ Laravel API (php-fpm/Octane)   │
                       └───────────────────────────────┘
                            ↓                 ↓
                     PostgreSQL (Neon)   Queue worker (systemd)
                            ↑                 ↓
                        Scheduler (systemd timer/cron)
                            ↓
                  Meta WhatsApp   ·   Asaas (Sandbox)
```

### O que JÁ existe no código
| Item | Estado | Onde |
|------|--------|------|
| Multi-tenancy (subdomínio) | ✅ | `ResolveTenant`, `TenantScope`, `CurrentTenant` |
| Platform Admin | ✅ | `routes/platform.php`, `EnsurePlatformAdmin` |
| Onboarding público | ✅ | `routes/onboarding.php`, `TenantProvisioningService` |
| SaaS Billing (trial/grace/suspensão) | ✅ | `app/Support/SaasBilling/*` |
| Asaas — pagamentos barbearia | ✅ | `PaymentManager`, `routes/webhooks.php` |
| Asaas — SaaS billing (separado) | ✅ | `SaasBillingManager`, webhook próprio |
| WhatsApp Meta + assinatura HMAC | ✅ | `VerifyWhatsAppSignature`, `WhatsAppWebhookController` |
| OTP (telefone) | ✅ | `PhoneVerificationController`, onboarding |
| Queue + Scheduler | ✅ (código) | `routes/console.php`, Jobs/Listeners |
| Tenant Setup + prontidão | ✅ | `TenantReadinessService`, `TenantSettingsController` |
| **Health checks** | ✅ (novo) | `GET /api/health`, `/api/health/ready` |
| **Trusted proxies** | ✅ (novo) | `bootstrap/app.php` (`TRUSTED_PROXIES`) |
| **Security headers** | ✅ (novo) | `SecurityHeaders` middleware |
| **CORS por env + wildcard tenant** | ✅ (novo) | `config/cors.php` |
| **Rate limiting por família** | ✅ (novo) | `AppServiceProvider` limiters |
| **Observabilidade (CLI)** | ✅ (novo) | `php artisan ops:status` |
| **Seeds prod vs dev + admin seguro** | ✅ (novo) | `ProductionSeeder`, `platform:create-admin` |

### O que depende do SEU ambiente (não dá para fazer pelo repositório)
- Registrar o **DNS wildcard** no provedor.
- Emitir o **certificado TLS wildcard** (DNS-01).
- Subir a VM/instância, instalar Nginx/PHP/Postgres client e aplicar os arquivos
  de `deploy/`.
- Configurar os **webhooks** nos painéis Meta e Asaas (URL pública).
- Preencher as **credenciais** reais (Meta, Asaas sandbox) via variáveis de
  ambiente — nunca no repositório.
- Aprovar os **templates** da Meta.
- Rodar os **smoke tests** no ambiente público.

---

## 2. Domínio e DNS

Não há domínio hardcoded no código — tudo vem de `TENANT_DOMAIN`.

Estrutura sugerida (conceitual):
- `*.hml.seudominio.com.br` → **wildcard** dos tenants (`navalha.hml…`, `imperial.hml…`).
- `app.hml.seudominio.com.br` → SPA / onboarding público.
- `admin.hml.seudominio.com.br` → Platform Admin.

Todos apontam para a **mesma** aplicação (mesmo A/AAAA record ou o wildcard).
Registros:
```
A     *.hml   → <IP>
A     app.hml → <IP>   (ou coberto pelo wildcard)
A     admin.hml → <IP> (ou coberto pelo wildcard)
```
Configure `TENANT_DOMAIN=hml.seudominio.com.br` no `.env` de HML. O
`ResolveTenant` extrai o rótulo à esquerda do domínio-base.

**Callbacks/webhooks** (URLs públicas):
- Meta WhatsApp: `https://app.hml.seudominio.com.br/api/webhooks/whatsapp`
- Asaas pagamentos: `https://app.hml.seudominio.com.br/api/webhooks/payments/asaas`
- Asaas SaaS billing: `https://app.hml.seudominio.com.br/api/webhooks/saas-billing/asaas`
- Google OAuth callback: `https://app.hml.seudominio.com.br/api/auth/google/callback`

> Webhooks não dependem de subdomínio de tenant (o tenant vem no payload), então
> use um host fixo (`app.hml…`) para eles.

---

## 3. HTTPS wildcard

Certificado **wildcard** `*.hml.seudominio.com.br` (+ apex `hml.seudominio.com.br`).
Como o wildcard exige validação **DNS-01**:

```bash
sudo certbot certonly --manual --preferred-challenges dns \
  -d 'hml.seudominio.com.br' -d '*.hml.seudominio.com.br'
```
(ou um plugin DNS do certbot para renovação automática).

Nenhum fluxo sensível pode depender de HTTP:
- **Cookies**: `SESSION_SECURE_COOKIE=true`.
- **OAuth/OTP/redirects/webhooks**: sempre `https://` nas URLs configuradas.
- **HSTS**: enviado pelo Nginx e reforçado pela API (`SecurityHeaders`, só quando
  `isSecure()`).
- **CORS**: origens `https://` explícitas (ver §5).
- **Sanctum**: auth por **token Bearer** (stateless) — não dependemos de cookie
  de sessão cross-site (ver §6).

---

## 4. Nginx / reverse proxy

Arquivo pronto: [`deploy/nginx/hml.conf.example`](../deploy/nginx/hml.conf.example).

Pontos críticos para o Laravel funcionar atrás do proxy:
- `proxy_set_header Host $host;` → o `ResolveTenant` lê o **subdomínio** correto.
- `proxy_set_header X-Forwarded-Proto $scheme;` → `isSecure()`/HSTS/URLs https.
- `proxy_set_header X-Forwarded-For` → IP real (rate limiting, logs).
- `TRUSTED_PROXIES` no `.env` faz o Laravel **confiar** nesses headers. Deve ser
  variável de ambiente real (funciona mesmo com `config:cache`).

O SPA é servido estático com fallback `try_files … /index.html`; `/api/*` vai
para o backend. **CSP** fica no host do SPA (Nginx), não na API.

---

## 5. Variáveis de ambiente

Auditoria completa e organizada por domínio em [`.env.example`](../.env.example):
APP · TENANCY · DATABASE · CACHE/SESSION/QUEUE · SECURITY/PROXY · LOGGING ·
FRONTEND · MAIL · GOOGLE · META · ASAAS (pagamentos) · ASAAS (SaaS billing) ·
STORAGE.

Regras:
- **Nenhum segredo no repositório.** `.env.example` só tem placeholders.
- Configurações obrigatórias ausentes falham de forma **explícita** quando o
  recurso é usado (ex.: WhatsApp sem credenciais → `WhatsAppNotConfiguredException`;
  Asaas sem chave → erro no uso, não silencioso).
- `APP_DEBUG=false`, `APP_ENV=staging`, `LOG_LEVEL=info` em HML.

---

## 6. Autenticação entre subdomínios

O app **não** usa cookie de sessão cross-subdomínio para o SPA: a autenticação é
por **token Bearer** (Sanctum), enviado no header `Authorization`.

Fluxo do onboarding (central → tenant):
```
app.hml…/onboarding → cria tenant → handoff token (uso único, cache) →
redirect para navalha.hml…/admin?onboarding_handoff=CODE →
RequireAdmin troca o CODE por um token real → sessão do SPA no subdomínio
```
- O **token real nunca** viaja na URL — só o código de handoff de uso único.
- Sem dependência de `SESSION_DOMAIN`/SameSite para o SPA (é token, não cookie).
- **CORS** (§5) precisa permitir as origens dos subdomínios de tenant — o
  `config/cors.php` gera o padrão a partir de `TENANT_DOMAIN`.

> Se algum dia migrar para cookie de sessão cross-site, aí sim revise
> `SESSION_DOMAIN=.hml.seudominio.com.br`, `SameSite=None; Secure` e
> `supports_credentials=true` (com origens explícitas, nunca `*`).

---

## 7. Isolamento multi-tenant

Garantido por `TenantScope` (filtro automático por `tenant_id`) + `BelongsToTenant`
(preenche `tenant_id` na criação; **ignora** qualquer `tenant_id` vindo do
cliente; proíbe trocar `tenant_id`). Cobre: clientes, serviços, barbeiros,
agendamentos, settings, payments, whatsapp, schedule exceptions.

Teste automatizado: `tests/Feature/MultiTenantIsolationTest.php`.

Validação manual em HML (dois tenants, `navalha` e `imperial`):
- Copiar URLs/IDs do tenant B autenticado no A → **404/403** (route model binding
  já vem escopado).
- Endpoints com IDs de outro tenant → não retornam dados.
- Ver checklist de smoke tests no runbook.

---

## 8. Queue worker

Código pronto (`QUEUE_CONNECTION=database`, Jobs para WhatsApp/pagamentos).
Supervisão: [`deploy/systemd/navalha-worker@.service`](../deploy/systemd/navalha-worker@.service).
- **Restart**: `Restart=always`, `RestartSec=5`.
- **Retries**: `--tries=3 --backoff=10` (depois vai para `failed_jobs`).
- **Timeout**: `--timeout=120`.
- **Reciclagem**: `--max-time=3600` (evita leaks; systemd reinicia).
- **Nº inicial**: 2 workers (`navalha-worker@1`, `@2`); escale conforme a fila.
- **Deploy/restart**: `php artisan queue:restart` (encerra gracioso).
- **Logs**: `journalctl -u 'navalha-worker@*'`.

## 9. Scheduler

[`deploy/systemd/navalha-scheduler.{service,timer}`](../deploy/systemd/) ou
[`deploy/cron/navalha-scheduler.cron`](../deploy/cron/navalha-scheduler.cron).
Roda `schedule:run` a cada minuto. Tarefas (ver `routes/console.php`):
- `whatsapp:send-reminders` (15 min)
- `payments:reconcile-pix` (5 min)
- `saas:process-subscription-lifecycle` (diário 03:00)
- `saas:reconcile-invoices` (horário)
- **heartbeat** (a cada minuto → `ops:status`/monitoração detectam scheduler parado)

Validação ao vivo: crie um agendamento e confirme o lembrete; deixe um PIX
pendente e veja a reconciliação; force um ciclo de billing (ver runbook).

---

## 10–13. Meta e Asaas

- **Meta WhatsApp** (§10/11): credenciais em `META_*`; webhook GET (handshake com
  `META_WHATSAPP_VERIFY_TOKEN`) e POST (assinatura HMAC com `META_APP_SECRET`,
  fail-closed). Templates precisam estar aprovados (ver
  [whatsapp-templates.md](whatsapp-templates.md)) — enquanto não estiverem, os
  envios ficam `status=failed` em `whatsapp_messages` sem quebrar a app.
- **Asaas pagamentos** (§12): `ASAAS_*` (sandbox); webhook
  `/api/webhooks/payments/asaas` autenticado por `asaas-access-token`. Fluxo:
  Customer → PIX → webhook → reconciliation → `PaymentPaid` → agendamento
  confirmado → WhatsApp.
- **Asaas SaaS billing** (§13): `SAAS_BILLING_ASAAS_*` — conta **da plataforma**,
  domínio **separado**; webhook `/api/webhooks/saas-billing/asaas`. Nunca misture
  com os pagamentos das barbearias.

Detalhes de payload/eventos: [payments.md](payments.md) e [saas-billing.md](saas-billing.md).

---

## Health, observabilidade, rate limiting, segurança

- **Health**: `GET /api/health` (liveness) e `GET /api/health/ready` (readiness:
  banco + cache; 503 se degradado). Sem dados sensíveis.
- **Observabilidade**: `php artisan ops:status [--json]` → banco, cache, fila
  pendente, `failed_jobs`, último heartbeat do scheduler, falhas recentes de
  WhatsApp/pagamento. Use em monitoração/cron.
- **Rate limiting** (por família, ajustável por env): `login`, `otp`,
  `availability`, `booking`, `webhook`. A chave inclui o Host do tenant.
- **Security headers**: `X-Content-Type-Options`, `X-Frame-Options`,
  `Referrer-Policy` e `HSTS` (só em HTTPS) em toda resposta de API.
- **CORS**: origens explícitas + padrão dos subdomínios; nunca `*` com credenciais.
