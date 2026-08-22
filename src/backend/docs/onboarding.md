# Onboarding público de barbearias (Fase H)

Cadastro self-service: uma nova barbearia se cria sozinha e chega ao próprio
ambiente, sem Platform Admin. Converge no **`TenantProvisioningService`** (mesma
criação usada pelo painel da plataforma — sem duplicar lógica).

## Fluxo

```
/cadastrar-barbearia → proprietário → barbearia+subdomínio → plano
→ verificação de telefone (OTP) → termos → register → handoff → subdomínio do tenant
```

## Rotas públicas (fora do ResolveTenant, CurrentTenant vazio)

`routes/onboarding.php` (prefixo `/api`, com **rate limiting**):
- `GET  /api/onboarding/plans` — planos ativos (preço/trial vêm do banco).
- `GET  /api/onboarding/terms` — versões vigentes de termos/privacidade.
- `POST /api/onboarding/subdomain/check` — disponibilidade (UX; a garantia é o UNIQUE).
- `POST /api/onboarding/phone/send` — envia OTP (throttle 8/min).
- `POST /api/onboarding/phone/verify` — verifica OTP → token de uso único (15/min).
- `POST /api/onboarding/register` — provisiona (10/min).
- `POST /api/onboarding/handoff` — troca o código de handoff pela sessão do owner.

## Telas (SPA)

`/cadastrar-barbearia` (wizard de 5 passos) e `/admin/primeiros-passos` (checklist
pós-cadastro). Reutilizam os componentes/HTTP/estado existentes.

## `TenantProvisioningService`

Ponto ÚNICO de criação (painel + onboarding). Provisionamento **atômico e local**
numa transação: `Tenant + owner (role dono) + assinatura inicial + defaults`. NÃO
faz chamadas externas (Asaas) — a cobrança segue o SaaS Billing. Efeitos
colaterais só **após o commit**, via evento `TenantProvisioned`.

## Subdomínio

Validação/normalização central em `Support\Platform\SubdomainValidator`
(+ Rule `App\Rules\Subdomain`): minúsculas, `[a-z0-9-]`, 3–60 chars, sem
reservados, único. **Reservados** em `config/onboarding.php` (`www, admin, api,
app, auth, register, billing, ...`) — configurável, num só lugar. **Concorrência**:
a checagem no frontend é só UX; a integridade é a constraint `UNIQUE(subdomain)` +
revalidação no `register` (corrida/double-submit → 422 amigável).

## Plano / Trial

Só planos `ativo=true` podem ser escolhidos; o frontend envia apenas `saasPlanId`
— **preço/trial/limites nunca vêm do navegador** (relidos do banco). O trial usa
`SaasPlan.trial_days` via `SaasBillingManager::startInitialSubscription`
(reaproveita o SaaS Billing; sem lógica paralela de trial). Plano pago sem trial
recebe um trial de fallback (`config('onboarding.fallback_trial_days')`) para o
dono entrar sem cobrança; plano grátis → `active`. **Nada é cobrado no cadastro**
(item 10) — a assinatura remota no Asaas é criada na conversão do trial (billing).

## OTP (reuso da Fase D)

Reutiliza 100% o `OtpService`/`PhoneVerification` da Fase D.2, sob um **tenant de
sistema** (`Support\Platform\SystemTenant`, `is_system=true`, oculto nas listagens)
— pois o OTP é tenant-scoped e ainda não há tenant. No `register`, o telefone do
owner precisa ser exatamente o verificado: `OtpService::consume` valida o token
(uso único, expira, amarrado ao telefone). `telefone_verificado_em` é gravado no
owner. Token consumido não é reutilizável.

## Termos

Aceite explícito obrigatório (`acceptedTerms` + versões que devem bater com
`config`). Gravados no tenant: `accepted_terms_at`, `terms_version`,
`privacy_version`. Nunca hardcoded como `true` no backend.

## Transação / idempotência

Provisionamento em `DB::transaction` (rollback se algo crítico falhar — nada de
tenant parcial). Double-submit é barrado por `UNIQUE(subdomain)` + token de OTP já
consumido → 422. Chamadas externas ficam fora da transação (via evento pós-commit).

## Autenticação e redirect entre domínios (item 21)

Auth é **por token (Bearer)**, não por cookie — evita as pegadinhas de cookie
cross-subdomain. Como `localStorage` é por-origem, a sessão não “atravessa” de
`app.dominio` para `navalha.dominio`. Solução: **handoff de uso único**:
`register` devolve `handoffToken` (código curto, TTL de `config`) + `redirectUrl`
(via `TenantUrlGenerator`); o SPA redireciona para
`redirectUrl?onboarding_handoff=CODE`; no destino, o `RequireAdmin` troca o código
por um token real (`POST /onboarding/handoff`) e grava a sessão. **O token real
nunca vai na URL.**

Variáveis relevantes em produção (documentadas): `TENANT_DOMAIN`,
`APP_FRONTEND_URL`, e — se algum dia a auth virar baseada em cookie —
`SESSION_DOMAIN=.dominio`, `SANCTUM_STATEFUL_DOMAINS`, CORS `allowed_origins` dos
subdomínios, cookies `Secure`/`SameSite`. Hoje, por ser token-based, não são
necessárias.

## Defaults do tenant

`status=active` (item 24), `whatsapp_mode=platform` (item 27), `online_payment_enabled=false`
(item 28), `timezone` padrão, horários padrão, `onboarding_completed_at=now`.
`Tenant.status` ≠ `SaasSubscription.status` (separação da Fase F preservada).

## Eventos / Jobs

`TenantProvisioned` (pós-commit) → `RecordTenantProvisioned` (auditoria/
observabilidade em `platform_audit_logs`). Ponto de extensão para boas-vindas
(WhatsApp/e-mail), analytics e CRM — desacoplado do provisionamento.

## Variáveis `.env`

```
ONBOARDING_SYSTEM_TENANT_ID=__platform__
ONBOARDING_FALLBACK_TRIAL_DAYS=7
ONBOARDING_HANDOFF_TTL=300
TERMS_VERSION=2026-08
PRIVACY_VERSION=2026-08
```

## Fora de escopo (item 33)

Domínio personalizado, múltiplas unidades, cartão/boleto/split/impostos, Embedded
Signup, PaymentAccount no cadastro, impersonação, indicação, cupons, checkout
complexo. Google no onboarding: o callback central + `state` já existem e podem
ser reutilizados numa fase futura sem quebrar nada.
