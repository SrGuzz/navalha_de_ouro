# Homologação no Koyeb (Fase J.B) — ALTERNATIVA HISTÓRICA

> ⚠️ **Não é mais o HML ativo.** O ambiente ativo é o **Northflank** — ver
> [northflank-hml.md](northflank-hml.md). Este documento fica só como referência
> da alternativa Koyeb (a ressalva do wildcard TLS abaixo foi o principal motivo
> da troca). O Dockerfile agora é neutro em `deploy/docker/Dockerfile`.

HML no Koyeb seria um **PaaS de containers**. **Não há VM/Nginx/systemd/Certbot** —
o edge do Koyeb faz DNS de entrada, TLS automático, load-balancing e health
checks. Os artefatos `deploy/nginx/*` e `deploy/systemd/*` **não são usados** aqui
(ver [`deploy/README.md`](../../../deploy/README.md)); ficam para um eventual
deploy em VM.

Substitui, para HML, as instruções de VM em [homologacao.md](homologacao.md) e
[production-runbook.md](production-runbook.md) nos pontos: deploy, TLS, domains,
health, worker, scheduler, logs, restart, secrets, proxy, rollback.

```
Internet → DNS → Koyeb Edge (TLS, LB, health) → Koyeb App
                                                   ├── Web Service   (FrankenPHP: API + SPA)
                                                   ├── Worker Service(php artisan queue:work)
                                                   └── Scheduler Svc (php artisan schedule:work)
                                            Neon Postgres (branch hml)
```

Uma imagem só (`deploy/docker/Dockerfile`, neutra) roda os 3 serviços — muda só o comando.

---

## Arquitetura de serviços (1 App, 3 Services)

| Service | Tipo | Comando | Porta | RUN_MIGRATIONS |
|--------|------|---------|-------|----------------|
| **web** | Web | *(CMD padrão)* `frankenphp php-server --listen :8000 --root public/` | 8000 | `true` |
| **worker** | Worker | `php artisan queue:work --queue=default --sleep=3 --tries=3 --backoff=10 --max-time=3600 --timeout=120` | — | `false` |
| **scheduler** | Worker | `php artisan schedule:work` | — | `false` |

- **Web** serve API + SPA no mesmo host (obrigatório: a identidade do tenant vem
  do Host do subdomínio; SPA e `/api` precisam do mesmo host). Modo **clássico**
  do FrankenPHP (sem Octane) — cada request é isolado, sem vazar `CurrentTenant`.
- **Scheduler** usa `schedule:work` (processo que dispara as tarefas devidas a
  cada minuto) — é o substituto container-native do cron/systemd timer. O
  heartbeat (`ScheduleWakeup` interno) mantém `ops:status` saudável.
- Só o **web** roda `migrate --force` (via `RUN_MIGRATIONS=true` no entrypoint);
  worker/scheduler herdam o schema.

---

## 1. Custom domains a criar no Koyeb (aba Domains do App)

Registre **individualmente** (cada um recebe TLS):

| Domínio | Uso |
|---------|-----|
| `app.hml.SEUDOMINIO` | Onboarding público + landing (SPA → `/api/onboarding/*`) |
| `admin.hml.SEUDOMINIO` | Platform Admin (SPA `/platform` → `/api/platform/*`) |
| `navalha.hml.SEUDOMINIO` | **Tenant A** (item 6) |
| `imperial.hml.SEUDOMINIO` | **Tenant B** (item 6) |

Todos apontam para o **mesmo** Web Service. (Não crie um Service por domínio.)

## 2. Registros DNS a criar

No seu provedor de DNS, um **wildcard** cobre todos de uma vez:

| Nome | Tipo | Valor |
|------|------|-------|
| `*.hml` | `CNAME` | `SEU-ORG-UUID.cname.koyeb.app` |

O alvo `SEU-ORG-UUID.cname.koyeb.app` aparece no Koyeb ao adicionar o 1º domínio.
(Alternativa: um `CNAME` por subdomínio — mais trabalhoso, mesmo efeito.)

## 3. Como fica o wildcard (a distinção que você levantou)

- **Wildcard DNS**: ✅ funciona — `*.hml` resolve todos os subdomínios para o Koyeb.
- **Wildcard custom domain + TLS wildcard no App**: ⚠️ **não documentado/garantido**
  pelo Koyeb. A doc fala em *"evitar criar um CNAME a cada subdomínio **que você
  adiciona no Koyeb**"* — ou seja, cada subdomínio ainda é **registrado no Koyeb**
  para ganhar seu certificado. Um subdomínio nunca registrado resolve no DNS mas
  **provavelmente falha no TLS**.
- **Para HML**: registramos o punhado fixo acima (4 domínios) — resolve tudo que
  o roteiro precisa. **Não** dependemos de wildcard TLS.
- **Para PRODUÇÃO** (tenant dinâmico), caminhos possíveis (fora do escopo J.B):
  (a) automatizar o registro do domínio do tenant via **API do Koyeb** no
  onboarding; (b) **Cloudflare** na frente com cert wildcard/on-demand; (c) proxy
  com on-demand TLS. Fica documentado como decisão de produção.

## 4. Como o TLS é emitido

Automático pelo Koyeb (Let's Encrypt) para **cada custom domain registrado**,
após o DNS resolver — clique **Refresh** no domínio. Sem certbot, sem VM.

## 5. TRUSTED_PROXIES no Koyeb (validado)

**Valor: `TRUSTED_PROXIES=*`** — mantido, com o cliente-IP tratado à parte.

**Headers que confiamos** (`bootstrap/app.php`): `X-Forwarded-For`,
`X-Forwarded-Host`, `X-Forwarded-Port`, `X-Forwarded-Proto`. NÃO confiamos no
header RFC 7239 `Forwarded` nem em headers específicos de outros proxies.

**Evidência (doc oficial do Koyeb — Edge Network):** o Koyeb *"segue o padrão de
`x-forwarded-for` e **anexa ao final** o IP que conectou"* e *"o **último** IP do
`x-forwarded-for` é o único que podemos **certificar como válido**"*. Seta também
`x-forwarded-host`. **Não menciona** `x-forwarded-proto`/`-port`.

**Achado (testado em `TrustedProxyTest`):** com `*`, o Symfony trata toda a cadeia
como confiável e `request()->ip()` devolve o **primeiro** segmento — que o
cliente **consegue forjar** (`X-Forwarded-For: 9.9.9.9, <ip-real-do-koyeb>` →
`request()->ip()` = `9.9.9.9`). Ou seja, `request()->ip()` **não** é confiável no
Koyeb.

**Mitigação aplicada (sem mexer no TrustProxies):** `App\Support\RequestIp::trusted()`
usa o **último** segmento do `X-Forwarded-For` (o que o Koyeb anexa e certifica).
Os **rate limiters** (login/otp/availability/booking/webhook) passaram a chavear
por `RequestIp::trusted()` — provado em teste que **rotacionar o prefixo forjado
não dribla** o limite (429 no 9º com o mesmo IP real). `request()->ip()` **não é
usado como fator de segurança**.

**host / proto:** `getHost()` (usado pelo `TenantResolver`) e `isSecure()` leem os
headers encaminhados — corretos **quando o Koyeb os seta de forma autoritativa**.
- `X-Forwarded-Host`: o Koyeb *"seta"* com o domínio realmente requisitado →
  `TenantResolver` resolve o tenant certo. **Confirme no Koyeb real** (curl abaixo)
  que um `X-Forwarded-Host` forjado **não** altera `host` (senão haveria risco de
  cross-tenant).
- `X-Forwarded-Proto`: o Koyeb **não documenta** setar. Se ausente, `isSecure()`
  pode vir **false** (o app recebe HTTP do mesh) → HSTS do app não sai e URLs
  geradas podem virar `http://`. **Confirme no curl**; se vier false, aplique
  `URL::forceScheme('https')` (staging/produção) — patch pequeno, não incluído
  ainda por falta de evidência do ambiente real.

**Limitações que permanecem:** o IP de cliente só é confiável para rate limit
(fator best-effort); não use como autenticação/autorização. Auth continua por
**token Bearer**. Cloudflare futuramente → trocar `TRUSTED_PROXIES` pelas CIDRs
da Cloudflare e revisar o "último IP".

### Curl de validação no Koyeb real

Endpoint de diagnóstico protegido (setar `DIAGNOSTICS_TOKEN` nas envs do Koyeb;
desabilitado/404 quando o env não existe — **remova depois de validar**):

```bash
# 1) IP: o forjado (9.9.9.9) deve aparecer em ip_request, mas ip_trusted deve ser
#    o IP real que o Koyeb anexou (o ÚLTIMO da cadeia).
curl -s https://app.hml.SEUDOMINIO/api/diagnostics/request \
  -H "X-Diagnostics-Token: SEU_TOKEN" \
  -H "X-Forwarded-For: 9.9.9.9"

# 2) Host: um X-Forwarded-Host forjado NÃO pode mudar "host" (senão = risco
#    cross-tenant). Esperado: host = navalha.hml.SEUDOMINIO (o real), não o forjado.
curl -s https://navalha.hml.SEUDOMINIO/api/diagnostics/request \
  -H "X-Diagnostics-Token: SEU_TOKEN" \
  -H "X-Forwarded-Host: imperial.hml.SEUDOMINIO"

# 3) Proto: confira "secure" e "xfp_present". Se secure=false, aplicar forceScheme.
curl -s https://app.hml.SEUDOMINIO/api/diagnostics/request \
  -H "X-Diagnostics-Token: SEU_TOKEN"
```

## 6. Queue Worker

Service **Worker** (sem porta), mesma imagem, comando:
```
php artisan queue:work --queue=default --sleep=3 --tries=3 --backoff=10 --max-time=3600 --timeout=120
```
- Restart automático: o Koyeb reinicia instância que cai; `--max-time=3600`
  recicla o processo (evita leak). Retries: 3 + backoff → depois `failed_jobs`.
- Redeploy substitui o container (não precisa de `queue:restart`).
- Instâncias: comece com **1**.

## 7. Scheduler

Service **Worker** (sem porta), comando:
```
php artisan schedule:work
```
Processo foreground que roda o scheduler a cada minuto (tarefas em
`routes/console.php`: reminders, reconciliação PIX, lifecycle SaaS, reconciliação
de faturas, **heartbeat**). Valide com `ops:status` (`scheduler_ok`). **1** instância.

## 8. Envs / Secrets no Koyeb

Cadastre como **Secret** (Koyeb → Secrets) os sensíveis e como env normal o resto.
Aplique aos 3 services (web/worker/scheduler), variando só `RUN_MIGRATIONS`.

**Secrets (sensíveis):**
```
APP_KEY                       (php artisan key:generate --show — gere e cole)
DB_PASSWORD                   (senha do branch hml — Neon console)
GOOGLE_CLIENT_SECRET
META_WHATSAPP_ACCESS_TOKEN
META_WHATSAPP_VERIFY_TOKEN
META_APP_SECRET
ASAAS_API_KEY
ASAAS_WEBHOOK_TOKEN
SAAS_BILLING_ASAAS_API_KEY
SAAS_BILLING_ASAAS_WEBHOOK_TOKEN
```

**Envs (não sensíveis):**
```
APP_NAME=Navalha de Ouro
APP_ENV=staging
APP_DEBUG=false
APP_URL=https://app.hml.SEUDOMINIO
LOG_CHANNEL=stderr            # streama pros logs do Koyeb (o disco é efêmero)
LOG_LEVEL=info

# Tenancy
TENANT_DOMAIN=hml.SEUDOMINIO
TENANT_LOCAL_SUBDOMAIN=       # VAZIO → exige subdomínio real (sem fallback)
TENANT_TIMEZONE=America/Sao_Paulo

# Banco (branch hml; host NÃO-pooled p/ evitar quirks de PgBouncer + migrations)
DB_CONNECTION=pgsql
DB_HOST=ep-sweet-night-ac7v5cdu.sa-east-1.aws.neon.tech
DB_PORT=5432
DB_DATABASE=neondb
DB_USERNAME=neondb_owner
DB_SSLMODE=require

# Infra da app
CACHE_STORE=database
QUEUE_CONNECTION=database
SESSION_DRIVER=database
SESSION_SECURE_COOKIE=true
TRUSTED_PROXIES=*

# Front / CORS (single-service = mesma origem; CORS quase não é exercido)
FRONTEND_URL=https://app.hml.SEUDOMINIO
CORS_ALLOWED_ORIGINS=https://app.hml.SEUDOMINIO,https://admin.hml.SEUDOMINIO

# Rate limits (ajuste se necessário)
RATE_LIMIT_LOGIN=10
RATE_LIMIT_OTP=8
RATE_LIMIT_AVAILABILITY=60
RATE_LIMIT_BOOKING=30
RATE_LIMIT_WEBHOOK=300

# Integrações (sandbox)
WHATSAPP_PROVIDER=meta
WHATSAPP_TEMPLATE_LANGUAGE=pt_BR
WHATSAPP_REMINDER_LEAD_HOURS=24
META_GRAPH_URL=https://graph.facebook.com
META_GRAPH_VERSION=v21.0
META_WHATSAPP_PHONE_NUMBER_ID=...
META_WHATSAPP_WABA_ID=...
META_WHATSAPP_BUSINESS_ID=...
PAYMENT_PROVIDER=asaas
ASAAS_ENVIRONMENT=sandbox
PAYMENT_RECONCILIATION_WINDOW_HOURS=24
SAAS_BILLING_PROVIDER=asaas
SAAS_BILLING_ASAAS_ENVIRONMENT=sandbox
SAAS_BILLING_GRACE_DAYS=7

# Só no service WEB:
RUN_MIGRATIONS=true            # worker/scheduler = false
GOOGLE_CLIENT_ID=...
GOOGLE_REDIRECT_URI=https://app.hml.SEUDOMINIO/api/auth/google/callback
```

> A senha do branch `hml` está no Neon console (Project *navalha.ouro* → branch
> `hml` → Connection string). O host **pooled** (`...-pooler...`) existe, mas para
> HML use o **não-pooled** acima (migrations + Laravel sem PgBouncer transaction-mode).

## Deploy / redeploy

- Conecte o repositório Git ao Koyeb; **Builder: Dockerfile**, path
  `deploy/docker/Dockerfile`, **context = raiz do repo**.
- Push na branch de deploy → build + rolling deploy (zero-downtime) gated pelo
  health check. `migrate --force` roda no entrypoint do web (idempotente).

## Health checks

Configure o health check do Web Service para **HTTP GET `/api/health`** na porta
8000 (liveness). Readiness disponível em `/api/health/ready` (banco+cache). Sem
dados sensíveis.

## Logs / observabilidade

- `LOG_CHANNEL=stderr` → logs no console do Koyeb (o filesystem é efêmero).
- `php artisan ops:status --json` pode ser rodado via **console/exec** do Koyeb no
  service web para checar banco/cache/fila/failed_jobs/scheduler.

## Rollback

- **Código**: Koyeb → Deployments → *Redeploy* de uma versão anterior.
- **Banco**: migrations aditivas; para reverter dados, use branch/PITR do Neon
  ou restore do dump (ver runbook). Sem rollback automático de migration destrutiva.

## Secrets já existentes no `.env` local

O `.env` de desenvolvimento contém segredos reais (Google, Asaas). **Não** os
reutilize como estão em HML público sem considerar rotação — em especial o
`GOOGLE_CLIENT_SECRET` e o `ASAAS_WEBHOOK_TOKEN`.
