# Homologação no Northflank (Fase J.B) — HML ATIVO

HML roda no **Northflank** (Developer Sandbox / free tier). Substitui o Koyeb, que
fica só como alternativa histórica ([docs/koyeb-hml.md](koyeb-hml.md)). **Sem VM,
Nginx, systemd ou Certbot.** Banco = branch **`hml`** já existente no Neon
(NÃO criar Postgres no Northflank).

Nenhuma regra de negócio muda — só a infraestrutura de deploy. O modelo
**single-service** (Laravel serve SPA + API) e o **Dockerfile** (agora neutro em
[`deploy/docker/Dockerfile`](../../../deploy/docker/Dockerfile)) são reaproveitados.

```
Internet → DNS (subdomínios HML) → Northflank Edge LB (TLS) → Web Service
                                                              ├── Worker Service (fila Redis)
                                                              └── Cron Job (schedule:run, 0 * * * *)
                                                       Redis privado + Neon Postgres (branch hml)
```

## Arquitetura (cabe no free tier: 2 Services + 1 Job)

| Recurso | Tipo Northflank | Comando | Porta | RUN_MIGRATIONS |
|--------|------------------|---------|-------|----------------|
| **web** | Service (build+deploy) | *(CMD padrão)* `frankenphp run --config /etc/caddy/Caddyfile` | 8000 (público) | `true` |
| **worker** | Service (deploy image) | `php artisan queue:work redis --queue=default --sleep=3 --tries=3 --backoff=10 --max-time=3600 --timeout=120` | — | `false` |
| **scheduler** | **Cron Job** `0 * * * *` | `php artisan schedule:run` | — | `false` |

- Uma imagem só: o **web** faz o build (Dockerfile); **worker** e **cron**
  reaproveitam a imagem construída (Northflank registry) só trocando o comando.
- **Scheduler = Cron Job nativo** (`0 * * * *`), não `schedule:work`. Em HML ele
  roda uma vez por hora para permitir que o compute gratuito do Neon suspenda.
  A fila continua imediata no Redis; o worker desconecta o Postgres depois de
  cada job e não mantém o Neon acordado enquanto está ocioso.

## 3. Web Service (single-service, preservado)
Serve `/`→SPA, `/admin`→SPA, `/assets/*`→build, `/api/*`→Laravel (fallback SPA em
`routes/web.php`). Já validado localmente. **Sem Octane** (FrankenPHP clássico).

## 4. Worker Service
Service sem porta, mesma imagem, comando `queue:work redis` (tries/backoff/
timeout/sleep/max-time já definidos). Lifecycle é do Northflank (restart
automático) — **sem systemd**. Usa as mesmas envs/secrets do backend. O worker
fica bloqueado no Redis e a aplicação chama `DB::disconnect()` entre jobs para
não manter uma conexão ociosa com o Neon.

## 5. Scheduler (Cron Job)
Cron Job nativo `0 * * * *` executando `php artisan schedule:run`. Em HML, alinhe
heartbeat, lembretes, reconciliações, faturas e métricas para o minuto zero de
cada hora. O ciclo de vida SaaS continua diário. As regras são idempotentes; o
trade-off consciente do ambiente gratuito é uma latência de até uma hora nas
rotinas de reconciliação. O heartbeat usa TTL de 120 minutos e tolerância de 75
minutos, coerentes com essa cadência.

## 6. Health checks
- **Liveness**: `GET /api/health` (porta 8000) — configure no health check do Web Service.
- **Readiness**: `GET /api/health/ready` (banco+cache) — use se o Northflank
  suportar readiness separada. Sem dados sensíveis.

## 7. Domínios
O Northflank suporta **wildcard subdomain + wildcard TLS via DCV**, mas o
**Developer Sandbox não habilita wildcard redirect**. No HML atual foram
cadastrados individualmente:

- `app.albert.dev.br` → Web Service, porta 8000;
- `navalha.albert.dev.br` → Web Service, porta 8000.

Novos tenants precisam de subdomínio + CNAME individual enquanto a conta estiver
no free tier. Em plano com wildcard habilitado, a arquitetura desejada continua:
```
*.hml.SEUDOMINIO → Northflank → Web Service → Laravel → TenantResolver
```
Assim `navalha.hml…`, `imperial.hml…`, `teste.hml…` roteiam **sem cadastrar cada
tenant**. `app.hml…`/`admin.hml…` também são cobertos pelo wildcard (a app
distingue por rota/prefixo, não por host — só `/api/*` de tenant passa pelo
ResolveTenant).

Passos ao migrar para um plano com wildcard (painel Northflank → Domains):
1. **Add domain** → advanced → routing = **wildcard redirect** (escolha a região).
2. Certificate generation = **wildcard via DCV**.
3. Verifique o domínio (registros DNS abaixo).
4. **Add subdomain** com valor `*` → **assign to the Web Service port (8000)**.

## 8. DNS
Zona atual delegada à **Cloudflare** (`emma.ns.cloudflare.com` e
`ivan.ns.cloudflare.com`):

| Nome | Tipo | Valor |
|------|------|-------|
| `app` | `CNAME` | `app.albert.dev.br.srgu-td7d.dns.northflank.app` |
| `navalha` | `CNAME` | `navalha.albert.dev.br.srgu-td7d.dns.northflank.app` |
| *(ownership)* nome mostrado | `TXT` | conteúdo de verificação de posse |

Os CNAMEs de tenants devem permanecer **DNS only**. O provisionamento automático
cria o CNAME individual na Cloudflare e cadastra/associa o mesmo subdomínio no
Northflank.

Nada de domínio hardcoded — a app usa `TENANT_DOMAIN=albert.dev.br`.

## 9. TLS
Gerenciado pelo Northflank (Let's Encrypt on-demand). **Sem certbot/nginx**.
Verificar: no painel o domínio fica "certificate issued"; testar
`curl -I https://navalha.albert.dev.br/api/health` (200 + cadeia TLS válida);
confirmar redirect HTTP→HTTPS.

## 10. TRUSTED_PROXIES (reavaliado para Northflank)
Evidência (doc Northflank): o LB **anexa** `X-Forwarded-For` com o IP do cliente
capturado no edge; TLS termina no edge. **Não documenta** posição
(leftmost/rightmost), overwrite/append, XFP/XFH, nem **CIDRs estáveis** do LB.

Validação no ambiente real: o Northflank sobrescreve XFF e XFP, mas preserva um
`X-Forwarded-Host` enviado pelo cliente. A aplicação mantém
**`TRUSTED_PROXIES=*`**, porém confia somente em `X-Forwarded-For` e
`X-Forwarded-Proto`; `X-Forwarded-Host` e `X-Forwarded-Port` foram removidos da
máscara confiável. Assim `getHost()` usa o `Host` real da conexão e não permite
troca de tenant via cabeçalho forjado.

Não há faixa de proxy publicada para whitelist e o container só recebe tráfego
pelo edge do Northflank (ingress-only). Controle compensatório:
isolamento de rede + auth por **token Bearer** (nunca por IP). XFP foi confirmado
presente e `isSecure()=true`.

## 11. RequestIp (verificado — implementação mantida)
`RequestIp::trusted()` hoje pega o **último** elemento do XFF. No ambiente real o
Northflank sobrescreveu o XFF forjado pelo cliente: `request()->ip()` e
`RequestIp::trusted()` retornaram o mesmo IP real. A implementação atual continua
compatível e não precisou mudar.

IP segue sendo best-effort (rate limit/observabilidade), nunca autorização.

## 12. Diagnóstico
`GET /api/diagnostics/request` continua **404 por padrão**. Para validar no
Northflank, setar `DIAGNOSTICS_TOKEN` temporariamente e:
```bash
# Descobrir a posição do IP real e se XFF do cliente é sobrescrito:
curl -s https://app.hml.SEUDOMINIO/api/diagnostics/request \
  -H "X-Diagnostics-Token: SEU_TOKEN" -H "X-Forwarded-For: 9.9.9.9"
#   → compare ip_request (1º) x ip_trusted (último) x o IP real esperado.

# Host forjado não pode mudar o tenant (isolamento):
curl -s https://navalha.hml.SEUDOMINIO/api/diagnostics/request \
  -H "X-Diagnostics-Token: SEU_TOKEN" -H "X-Forwarded-Host: imperial.hml.SEUDOMINIO"
#   → host deve permanecer navalha.hml.SEUDOMINIO.

# Proto/secure:
curl -s https://app.hml.SEUDOMINIO/api/diagnostics/request -H "X-Diagnostics-Token: SEU_TOKEN"
#   → secure=true e xfp_present=true (se false, avaliar URL::forceScheme('https')).
```

Validação real em 2026-08-22: XFF forjado foi sobrescrito; `ip_request` e
`ip_trusted` retornaram o mesmo IP real; XFP presente e `secure=true`; após a
correção da máscara de proxies, XFH forjado não alterou o host do tenant.
`DIAGNOSTICS_TOKEN` foi removido do Secret Group. Depois de cada validação, o
endpoint deve voltar a 404 — item do go-live checklist.

## 13. Envs / Secrets (cadastrar no Northflank — Secret Group ligado aos 3 recursos)

**Secrets (mecanismo de secrets do Northflank — nunca no repo):**
```
APP_KEY, DB_PASSWORD, GOOGLE_CLIENT_SECRET, RESEND_API_KEY,
META_WHATSAPP_ACCESS_TOKEN, META_WHATSAPP_VERIFY_TOKEN, META_APP_SECRET,
ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN,
SAAS_BILLING_ASAAS_API_KEY, SAAS_BILLING_ASAAS_WEBHOOK_TOKEN,
DIAGNOSTICS_TOKEN            # só durante a validação; depois remover
NORTHFLANK_API_TOKEN, CLOUDFLARE_API_TOKEN # provisionamento de novos tenants
```

**Envs (por grupo):**
```
# APP
APP_NAME=Navalha de Ouro
APP_ENV=staging
APP_DEBUG=false
APP_URL=https://app.hml.SEUDOMINIO
LOG_CHANNEL=stderr
LOG_LEVEL=info
# TENANCY
TENANT_DOMAIN=hml.SEUDOMINIO
TENANT_LOCAL_SUBDOMAIN=            # vazio → exige subdomínio real
TENANT_TIMEZONE=America/Sao_Paulo
# DATABASE (branch hml — host NÃO-pooled; NUNCA production)
DB_CONNECTION=pgsql
DB_HOST=ep-sweet-night-ac7v5cdu.sa-east-1.aws.neon.tech
DB_PORT=5432
DB_DATABASE=neondb
DB_USERNAME=neondb_owner
DB_SSLMODE=require
# CACHE / SESSION / QUEUE (não usar o Neon para estado efêmero)
CACHE_STORE=redis
SESSION_DRIVER=redis
SESSION_SECURE_COOKIE=true
QUEUE_CONNECTION=redis
REDIS_URL=rediss://...             # addon privado/TLS do Northflank
REDIS_QUEUE_CONNECTION=default
REDIS_CACHE_CONNECTION=cache
# FRONTEND / SECURITY
FRONTEND_URL=https://app.hml.SEUDOMINIO
CORS_ALLOWED_ORIGINS=https://app.hml.SEUDOMINIO,https://admin.hml.SEUDOMINIO
TRUSTED_PROXIES=*
RATE_LIMIT_LOGIN=10
RATE_LIMIT_OTP=8
RATE_LIMIT_AVAILABILITY=60
RATE_LIMIT_BOOKING=30
RATE_LIMIT_WEBHOOK=300
# PHONE VERIFICATION / FIREBASE
PHONE_VERIFICATION_PROVIDER=firebase
FIREBASE_PROJECT_ID=navalha-de-ouro-a8489
# META / ASAAS / SAAS BILLING (sandbox)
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
SAAS_BILLING_HTTP_TIMEOUT=20
SAAS_BILLING_HTTP_CONNECT_TIMEOUT=5
# Webhook SaaS no Asaas da plataforma: POST https://app.<domínio>/api/webhooks/saas-billing/asaas
# eventos PAYMENT_CREATED, PAYMENT_UPDATED, PAYMENT_CONFIRMED, PAYMENT_RECEIVED,
# PAYMENT_OVERDUE, PAYMENT_DELETED, PAYMENT_REFUNDED, PAYMENT_CREDIT_CARD_CAPTURE_REFUSED,
# PAYMENT_REPROVED_BY_RISK_ANALYSIS. Cartão: tokenização precisa estar habilitada na conta.
# GOOGLE / MAIL (opcionais)
GOOGLE_CLIENT_ID=...
GOOGLE_REDIRECT_URI=https://app.hml.SEUDOMINIO/api/auth/google/callback
MAIL_MAILER=resend
MAIL_FROM_ADDRESS=nao-responda@email.SEUDOMINIO
MAIL_FROM_NAME=Navalha de Ouro
# PROVISIONAMENTO AUTOMÁTICO DE TENANTS
TENANT_DOMAIN_PROVISIONING_ENABLED=true
NORTHFLANK_TEAM_ID=...
NORTHFLANK_DOMAIN=albert.dev.br
NORTHFLANK_PROJECT_ID=navalha-de-ouro-hml
NORTHFLANK_SERVICE_ID=web
NORTHFLANK_PORT_NAME=p01
CLOUDFLARE_ZONE_ID=...
# BAIXO CONSUMO DO NEON FREE (HML)
SCHEDULER_HEARTBEAT_CRON="0 * * * *"
SCHEDULER_HEARTBEAT_TTL_MINUTES=120
SCHEDULER_HEARTBEAT_MAX_AGE_MINUTES=75
WHATSAPP_REMINDERS_CRON="0 * * * *"
PAYMENT_RECONCILE_CRON="0 * * * *"
SAAS_INVOICES_CRON="0 * * * *"
PLATFORM_METRICS_CRON="0 * * * *"
# Só no WEB:
RUN_MIGRATIONS=true               # worker/cron = false
```

**Build args do Web Service** (o Vite embute estes valores no bundle; runtime
env não substitui build arg):
```env
VITE_FIREBASE_API_KEY=valor do app Web no Firebase
VITE_FIREBASE_AUTH_DOMAIN=navalha-de-ouro-a8489.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=navalha-de-ouro-a8489
VITE_FIREBASE_APP_ID=valor do app Web no Firebase
VITE_GOOGLE_MAPS_API_KEY=chave de navegador do Google Maps (uma por ambiente)
VITE_GOOGLE_MAPS_MAP_ID=Map ID do Google Maps Platform (uma por ambiente)
```
O Dockerfile traz defaults públicos para o projeto Firebase atual de HML, mas
os build args devem ser sobrescritos quando produção ganhar um projeto separado.

**Google Maps (só o painel).** Em Configurações › Dados da barbearia, "Marcar no
mapa" abre o mapa do Google (satélite) para o dono marcar a entrada; o site do
cliente continua com o iframe sem chave, agora com as coordenadas salvas. A chave
é de navegador (vai no bundle) e precisa, no Google Cloud: restrição por site
(`https://*.albert.dev.br/*` em HML), restrição por API (Maps JavaScript +
Geocoding), limite diário de uso nas duas APIs e alerta de orçamento. Sem os dois
build args, o painel mostra só a prévia. A CSP (Caddyfile e `SecurityHeaders`)
libera `maps.googleapis.com` em script/connect, as fontes do Google e `blob:` em
worker/img; se o mapa não abrir, confira no console do navegador se houve
bloqueio de CSP ou "RefererNotAllowedMapError".

No Firebase Console, confirmar antes do smoke test: provedor **Phone** habilitado,
plano **Blaze**/billing ativo, SMS Region Policy permitindo **Brasil** e
`app.albert.dev.br` em **Authorized domains** (`navalha.albert.dev.br` também,
caso a verificação de cliente seja exposta nesse host).

**Domínio de cada barbearia no Firebase (automático).** O Firebase não aceita
curinga em *Authorized domains*: sem o host na lista, o SMS falha com
"Falha na verificação de segurança" (`auth/captcha-check-failed`). Depois que o
provisionamento ativa a barbearia, o job `AuthorizeFirebaseDomain` inclui o host
pela Identity Toolkit Admin API (não bloqueia a ativação; falha fica na
auditoria como `tenant_firebase_domain_failed`). Para ligar:
1. Google Cloud Console do projeto Firebase → IAM → Contas de serviço → criar
   uma conta só para isso, com o papel **Firebase Authentication Admin**.
2. Gerar uma chave JSON, converter para base64 (uma linha) e salvar no Secret
   Group como `FIREBASE_ADMIN_CREDENTIALS` (web e worker). Apagar o arquivo local.
3. Barbearias que já existiam: `php artisan firebase:authorize-domains`
   (idempotente; `--tenant=<id>` para uma só).
A senha do branch `hml` está no Neon console (Project *navalha.ouro* → branch
`hml` → Connection string). Host **não-pooled** acima (migrations + Laravel).

## 14. Neon (branch hml — já existe, não recriar)
Antes do deploy, confirmar (não usar `migrate:fresh`):
```bash
# Aponte DB_* para o branch hml e rode:
php artisan migrate:status     # deve listar tudo aplicado (batch 11)
php artisan migrate --force    # só se aparecer algo pendente
```
O branch `hml` já foi verificado schema-completo (50 migrations). `production`
nunca é usado pelo HML.

## 15. Build
O Dockerfile faz: composer (--no-dev), npm ci + `npm run build` do SPA, copia
`dist/` para `public/`, prepara Laravel. **MSW desligado em produção**
(`import.meta.env.PROD` em `main.tsx`). Nada muda por trocar de plataforma.

## 16. Start command
Web = CMD padrão do Dockerfile (`frankenphp run --config /etc/caddy/Caddyfile`).
Worker/cron sobrescrevem o comando (tabela acima). **Mesma stack (FrankenPHP)** —
não trocar servidor por trocar de plataforma.

## 17. Passo a passo no painel do Northflank
1. **Project** → criar (escolher região).
2. **Secret Group** → adicionar todas as envs/secrets (§13); linkar aos 3 recursos.
3. **Web Service** (Combined/Build+Deploy):
   - Source: repositório Git; Build: **Dockerfile**, path `deploy/docker/Dockerfile`, context `/`.
   - Port **8000**, público, HTTP; Health check **GET /api/health**.
   - Env: `RUN_MIGRATIONS=true`; instâncias: 1.
   - Build args: conferir os quatro `VITE_FIREBASE_*` da seção 13.
4. **Worker Service** (Deploy image = imagem buildada pelo web):
   - Command: `php artisan queue:work redis --queue=default --sleep=3 --tries=3 --backoff=10 --max-time=3600 --timeout=120`.
   - Sem porta; `RUN_MIGRATIONS` ausente/false; 1 instância.
5. **Cron Job** (Deploy image = mesma imagem):
   - Schedule `0 * * * *`; Command: `php artisan schedule:run`.
6. **Custom Domains** (§7) → wildcard redirect + wildcard DCV → DNS (§8) → assign `*` ao Web Service.
7. Verificar TLS (§9) e health; rodar os curls de diagnóstico (§12); **remover `DIAGNOSTICS_TOKEN`**.

## 18. Free tier (Developer Sandbox)
Plano: web (Service 1) + worker (Service 2) + scheduler (Job 1) = **2 Services + 1
Job** → cabe no limite informado (2 Services + 2 Jobs). Não criar recursos extras
que forcem plano pago. Confirme na página de pricing do Northflank os limites de
CPU/RAM por recurso do Sandbox.

## Testes executados (repo)
- Backend **314 verdes** (inclui `TrustedProxyTest`/`HealthCheckTest`); SPA build ok;
  single-service validado localmente (`/`, `/admin`, `/assets`, `/api`, 404 JSON).
- Nada específico do Northflank pode ser testado sem o ambiente real (domínios,
  TLS, XFF, cron) — ver §19.

## 19. Só verificável após o deploy real
- Wildcard TLS emitido para `*.hml.SEUDOMINIO` (DCV).
- XFF: posição do IP real e se XFF do cliente é sobrescrito (§11) → confirma/ajusta `RequestIp`.
- XFH não forjável (isolamento) e XFP presente/`isSecure()` (§10).
- Cron Job dispara no minuto zero de cada hora (heartbeat/`ops:status`).
- Build do Dockerfile no Northflank (provável 1 iteração).
- Isolamento entre 2 tenants, onboarding/handoff, Platform Admin, concorrência
  (Postgres real), Playwright, webhooks Meta/Asaas.
