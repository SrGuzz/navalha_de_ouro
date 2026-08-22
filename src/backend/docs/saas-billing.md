# Billing SaaS (plataforma → tenant)

Cobrança da **assinatura da plataforma** paga pela barbearia. Domínio
**totalmente separado** de `payments`/`payment_accounts` (cliente → barbearia):
tabelas `saas_*`, conta Asaas **da plataforma** (credenciais globais), webhook e
provider próprios.

```
Tenant → SaasSubscription → SaasInvoice (mensalidade) → conta Asaas da Plataforma
```

## Provider

- **`SaasBillingProvider`** (interface, separada de `PaymentProvider`):
  `createCustomer`, `createSubscription`, `cancelSubscription`, `getSubscription`,
  `getPayment`.
- **`AsaasSaasBillingProvider`** usa a assinatura recorrente nativa do Asaas
  (`POST /subscriptions`, `cycle=MONTHLY`, `billingType=PIX`) — recorrência real,
  não simulada; cada ciclo gera uma cobrança PIX = uma `SaasInvoice`.
- **`AsaasClient`** é o transporte HTTP de baixo nível (conta da plataforma). O
  provider de pagamentos das barbearias continua totalmente à parte.
- **`SaasBillingManager`** é o serviço central (subscribe, changePlan, cancel,
  grantTrial, suspend, reactivate) — único lugar que decide o provider.

## Customer persistido

`saas_billing_profiles` guarda o `provider_customer_id` do tenant na conta da
plataforma (um por provider) — o customer **não** é recriado a cada mês.

## Assinatura (ciclo de vida)

`SaasSubscription.status` (enum): `trialing → active → past_due → suspended`,
`canceled`, `expired`. **Uma só vigente por tenant** (índice único parcial +
checagem no manager). Estado FINANCEIRO ≠ `Tenant.status` (administrativo).

- **Trial:** `trial_days` no plano → `trialing` com `trial_ends_at`; features
  funcionam normalmente. Pagou → `active`; não pagou → `past_due` (sem suspender
  no mesmo segundo).
- **Grace period:** `past_due` mantém acesso até `grace_period_ends_at`
  (`SAAS_BILLING_GRACE_DAYS`, default 7). Depois → `suspended` (só restrição de
  acesso; nada é apagado).
- **Cancelamento:** registra `cancelled_at`, mantém acesso até
  `current_period_end`, interrompe a recorrência no provider. Histórico preservado.
- Transições por TEMPO ficam no command `saas:process-subscription-lifecycle`
  (diário, sem HTTP).

## Faturas + regra única de transição

`saas_invoices` = histórico financeiro (qual venceu / foi paga / quanto).
Webhook e reconciliação compartilham **`SaasSubscriptionSynchronizer`** (única
regra `invoice pending → paid` → ativa/renova a assinatura), com transação +
lock + guarda de estado + idempotência → **um** `SaasInvoicePaid` mesmo com
webhook e reconciliação concorrentes.

## Webhook + reconciliação

- Webhook **separado**: `POST /api/webhooks/saas-billing/asaas` (token
  `SAAS_BILLING_ASAAS_WEBHOOK_TOKEN`, fail-closed). Resolve a entidade pelo
  payload (`payment.subscription` → assinatura; `payment.id` → fatura). Idempotência
  em `saas_billing_webhook_events`.
- Reconciliação: `saas:reconcile-invoices` (horária) despacha `ReconcileSaasInvoice`;
  o Job consulta o provider e aplica pela mesma regra. Falha de consulta **não**
  marca fatura como falha (retenta).

## Acesso, features e limites (centralizados)

- **`CheckTenantSubscription`** (middleware, após ResolveTenant) usa
  **`SubscriptionGate`**: bloqueia quando a assinatura não permite acesso, mas
  libera `api/billing*` e `api/auth/*` para o tenant se regularizar. Sem
  assinatura → não bloqueia (grandfather).
- **`PlanFeatureManager`**: `$tenant->hasFeature('custom_whatsapp')`. Flags
  dedicadas (custom_whatsapp, online_payments) + array `features` do plano.
- **`UsageLimitManager`**: `$tenant->limit('max_barbers')` e `canCreate('barbers')`
  — aplicado em `BarbeiroController`/`UserController`. `max_whatsapp_messages`
  exposto como uso (`342 / 500`) para política futura. Limite null = ilimitado.
- **Downgrade nunca apaga dados**: só troca o plano; criações novas é que ficam
  bloqueadas se excederem o novo limite.

## Troca de plano (sincronizada com o provider)

Política **simples**: upgrade/downgrade valem no **próximo ciclo** (novo preço),
sem pró-rata. O valor vem SEMPRE do `SaasPlan` — o frontend só informa `plan_id`.

**Consistência local↔remoto (remote-first):** `SaasBillingManager::changePlan`
atualiza a assinatura no Asaas PRIMEIRO (`updateSubscription`, `value` do plano,
`updatePendingPayments=false`); só após confirmação grava o `saas_plan_id` local
e emite `SaasPlanChanged`. Se o provider recusar → nada muda localmente e o
evento não é emitido. Se o remoto atualizar mas o local falhar → registra
`subscription_plan_desync` (não esconde a inconsistência). Assinaturas sem
`provider_subscription_id` (planos grátis) trocam só localmente.

**Reconciliação de divergência:** `SaasBillingManager::reconcilePlan($sub)`
compara o `value` remoto com o preço do plano local (fonte da verdade) e, se
divergirem, audita `subscription_out_of_sync` e re-aplica no provider —
reutilizando o mesmo provider/auditoria, sem infra concorrente.

## Super Admin

Rotas `/api/platform/...` (auth + `platform_admin`): listar assinaturas/faturas,
inadimplentes, trocar plano, conceder trial, suspender/reativar. Toda ação é
**auditada** (`saas_billing_audit_logs`, com o actor).

## Auditoria & eventos

- `saas_billing_audit_logs`: trial_started, subscription_created, invoice_created,
  invoice_paid, subscription_activated, subscription_past_due,
  subscription_suspended, plan_changed, subscription_cancelled — nunca credenciais.
- Eventos de domínio (extensíveis a e-mail/WhatsApp/analytics):
  `SaasSubscriptionCreated/Activated/PastDue/Suspended/Cancelled`, `SaasPlanChanged`,
  `SaasInvoicePaid`.

## Variáveis `.env`

```
SAAS_BILLING_PROVIDER=asaas
SAAS_BILLING_ASAAS_ENVIRONMENT=sandbox
SAAS_BILLING_ASAAS_API_KEY=            # conta Asaas DA PLATAFORMA (global)
SAAS_BILLING_ASAAS_WEBHOOK_TOKEN=      # header asaas-access-token do webhook SaaS
SAAS_BILLING_GRACE_DAYS=7
```

> **Operação:** queue worker + `schedule:run` obrigatórios (lifecycle e
> reconciliação) — ver [deployment.md](deployment.md).

## Fora de escopo (por decisão)

Cartão/boleto do SaaS, split, pró-rata complexo, billing anual completo,
múltiplas moedas, impostos, carteira interna. A arquitetura comporta esses passos
sem refação.
