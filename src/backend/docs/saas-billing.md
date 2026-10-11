# Billing SaaS (plataforma → tenant)

Cobrança da **assinatura da plataforma** paga pela barbearia. Domínio
**totalmente separado** de `payments`/`payment_accounts` (cliente → barbearia):
tabelas `saas_*`, conta Asaas **da plataforma** (credenciais globais), webhook e
provider próprios.

```
Tenant → SaasSubscription → SaasInvoice (mensalidade) → conta Asaas da Plataforma
```

## Provider

- **`SaasBillingProvider`** (interface, separada de `PaymentProvider`): customer
  (criar/atualizar), assinatura (criar/atualizar valor/ciclo/forma/cartão,
  cancelar, consultar), cobrança (consultar, pagar com cartão tokenizado, QR PIX,
  linha digitável) e `tokenizeCard`.
- **`AsaasSaasBillingProvider`** usa a assinatura recorrente nativa do Asaas
  (`POST /subscriptions`, `cycle=MONTHLY|YEARLY`) — recorrência real, sem cron
  local criando cobranças. `billingType` segue a preferência do dono: `PIX`,
  `BOLETO` ou `CREDIT_CARD` (com token); preferência cartão ainda sem cartão →
  `UNDEFINED` (a fatura aceita qualquer forma). Cada ciclo = uma `SaasInvoice`.
- Timeouts HTTP explícitos (`SAAS_BILLING_HTTP_TIMEOUT`=20s,
  `SAAS_BILLING_HTTP_CONNECT_TIMEOUT`=5s). Timeout = resultado **incerto**:
  criação de assinatura procura pelo `externalReference` antes de recriar;
  cobrança no cartão fica "em verificação" e é consultada antes de nova tentativa.
- **`AsaasClient`** é o transporte HTTP de baixo nível (conta da plataforma). O
  provider de pagamentos das barbearias continua totalmente à parte.
- **`SaasBillingManager`** é o serviço central (subscribe, changePlan, cancel,
  grantTrial, suspend, reactivate) — único lugar que decide o provider.

## Customer persistido

`saas_billing_profiles` guarda o `provider_customer_id` do tenant na conta da
plataforma (um por provider) — o customer **não** é recriado a cada mês. O mesmo
registro guarda a **forma de pagamento** (`billing_type`), o **cartão da
recorrência** (só `card_token` cifrado + bandeira/últimos 4 + data/IP cifrado da
autorização) e os **dados de cobrança** do responsável (nome, e-mail, CPF/CNPJ
cifrado, CEP, número, telefone). O cartão é tokenizado no customer da
**plataforma**; nunca reutiliza `customer_cards` (carteira dos clientes da
barbearia). PAN/CVV nunca são persistidos nem logados.

Contratos existentes: a migration cria o perfil com `PIX` (o mesmo `billingType`
das remotas já criadas) e não chama o provider — nenhuma cobrança nova.

**Avisos do Asaas ao dono:** logo depois de criar o customer (antes da 1ª
cobrança), `SaasBillingManager::silenciarAvisosPorMensagem` desliga WhatsApp, SMS
e ligação em todas as notificações dele (`GET /customers/{id}/notifications` +
`PUT /notifications/batch`). O e-mail com o link da fatura continua, porque a
plataforma não envia e-mail de fatura próprio. Se falhar, a cobrança segue e fica
um aviso no log. Para customers criados antes: `php artisan
saas:desligar-avisos-asaas` (idempotente). `SAAS_BILLING_ASAAS_MESSAGE_NOTIFICATIONS=true`
deixa os avisos como o Asaas configura.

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
  (diário, sem HTTP). Grace vencido → `suspended` com `suspension_reason=financial`.
- **Suspensão administrativa** (`SaasBillingManager::suspend`, plataforma) grava
  `suspension_reason=administrative`: **pagamento nunca a remove** (só
  `reactivate`). Suspensões antigas sem registro de origem foram migradas como
  administrativas (conservador).

### Recorrência remota (contratação, trial e 1ª cobrança)

- Cadastro (onboarding/painel da plataforma) cria só a assinatura LOCAL na
  transação; **após o commit** a fila roda `PrepareSaasRecurrence` para planos
  pagos. Plano grátis nunca chama o Asaas.
- **Com trial, nada é criado no Asaas durante o teste.** O Asaas emite a 1ª
  cobrança no instante em que a assinatura é criada; por isso a recorrência só
  nasce depois do fim do trial (do plano ou o de fallback
  `ONBOARDING_FALLBACK_TRIAL_DAYS`). `ensureRemoteSubscription` adia
  (`remote_subscription_deferred_until_trial_end`) e o
  `saas:process-subscription-lifecycle` (diário), ao mover o trial vencido para
  `past_due` (+ grace), despacha `PrepareSaasRecurrence`: a 1ª cobrança vence
  no dia em que é criada e o `billing_anchor_day` passa a ser esse dia. Sem
  trial, a recorrência é criada na contratação e vence no fim do período vigente.
- Os dados de cobrança continuam sendo conferidos no trial, para o dono
  completar a tempo (`missing_billing_data` aparece no painel).
- Sem CPF/CNPJ (perfil ou `tenants.cnpj`) a criação espera: `remote_setup_error=
  missing_billing_data` e o painel pede os dados. Salvar os dados (ou a forma de
  pagamento) dispara a preparação de novo.
- Tempos coerentes: HTTP ≤ 25s/chamada → job `timeout=80s` < lock 90s ≤
  `retry_after` 90s; `tries=5`, backoff 1/5/15/30 min. Falha de criação relança
  (retry); faltando dados, não.

### Período e aniversário

O período pago vai do **vencimento** da fatura ao próximo aniversário
(`billing_anchor_day`, o dia do 1º vencimento): pagar atrasado não desloca o
ciclo; meses curtos usam o último dia (31 → 28/02 → 31/03) sem mudar a âncora.
Nunca encurta período já concedido. Sem pró-rata, multa ou juros.

## Faturas + regra única de transição

`saas_invoices` = histórico financeiro (qual venceu / foi paga / quanto), com
três formas SEPARADAS: **emitida** (`issued_billing_type`, fixa), **disponível
agora** (`billing_type`; `UNDEFINED` = qualquer) e **efetivamente paga**
(`paid_billing_type` + `paid_card_brand`/`paid_card_last4`, só do provider);
links (`invoice_url`, `bank_slip_url`), período pago e estado da cobrança no
cartão (`card_charge_state`). Registros antigos sem informação ficam `null`
(exibidos como "Não informada" — nada é deduzido). Histórico por fatura em
`saas_invoice_events` (emissão, trocas de forma, tentativas/recusas no cartão,
confirmação, vencimento, estorno), sem dados sensíveis.
Webhook e reconciliação compartilham **`SaasSubscriptionSynchronizer`**:

- transições aceitas: `pending → paid|expired|cancelled|refunded`,
  `expired → paid|cancelled|refunded`, `cancelled → paid`, `paid → refunded`;
  evento fora de ordem (ex.: OVERDUE depois de RECEIVED) é ignorado e auditado
  (`invoice_transition_ignored`);
- transação + lock + guarda de estado + idempotência → **um** `SaasInvoicePaid`;
- só confirmação financeira (RECEIVED/CONFIRMED) libera acesso — nunca criar
  cobrança, cadastrar cartão, link de retorno ou evento de assinatura;
- pagar uma fatura antiga com **outra vencida** em aberto não libera
  (`payment_partial_still_blocked`); suspensão administrativa é mantida
  (`payment_kept_admin_suspension`).

## Webhook + reconciliação

- Webhook **separado**: `POST /api/webhooks/saas-billing/asaas` (token
  `SAAS_BILLING_ASAAS_WEBHOOK_TOKEN`, fail-closed). Resolve a entidade pelo
  payload (`payment.subscription` → assinatura; `payment.id` → fatura). Idempotência
  em `saas_billing_webhook_events`.
- Reconciliação: `saas:reconcile-invoices` (horária) despacha `ReconcileSaasInvoice`
  para pendentes recentes, **vencidas** (pagamento atrasado com webhook perdido) e
  cobranças de cartão **em verificação**; o Job consulta o provider e aplica pela
  mesma regra. Falha de consulta **não** marca fatura como falha (retenta).
- Recusa de cartão (`PAYMENT_CREDIT_CARD_CAPTURE_REFUSED`,
  `PAYMENT_REPROVED_BY_RISK_ANALYSIS`) marca a tentativa como falha, sem mudar o
  status financeiro.

## Faturas no painel da barbearia (`/admin/faturas`, só o dono)

| Rota (tenant) | Quem | O quê |
|---|---|---|
| `GET /api/billing` | dono | plano, status, trial, próximo vencimento, restrição, forma, dados (mascarados) |
| `GET /api/billing/status` | toda a equipe | `access`, `reason`, `graceEndsAt`, `canManage` (papel do servidor) |
| `GET /api/billing/invoices?page=` | dono | histórico paginado de TODAS as assinaturas do tenant |
| `GET /api/billing/invoices/{id}` | dono | detalhe + PIX (QR/copia e cola), boleto (linha/PDF), link; 404 fora do tenant |
| `PUT /api/billing/profile` | dono | dados de cobrança (remote-first no customer) |
| `POST /api/billing/payment-method` | dono | `PIX`/`BOLETO`/`CREDIT_CARD` (+cartão novo ou salvo, consentimento obrigatório) |
| `POST /api/billing/invoices/{id}/pay` | dono | escolher como pagar ESTA fatura: `PIX`, `BOLETO` ou `CREDIT_CARD` (salvo ou cartão só desta fatura, `consent` obrigatório) |
| `GET /api/platform/saas-invoices[/{id}]` | plataforma | emitida/disponível/paga via + histórico |
| `POST /api/platform/saas-invoices/{id}/payment-method` | plataforma | disponibilizar `PIX`/`BOLETO` na fatura (cartão só pelo dono) |

- Trocar a forma vale para as **próximas** cobranças (`updatePendingPayments=false`):
  não cria dívida nem reemite faturas; as emitidas mantêm a forma original.
  Troca para cartão: forma remota → cartão remoto; falha no cartão volta a forma
  anterior (compensação). Lock por tenant (409 em alteração concorrente).
- **Pagar uma fatura por outro meio** (`SaasInvoicePaymentService`), sempre na
  MESMA cobrança do Asaas — sem segunda dívida, valor/vencimento/período
  preservados, preferência da assinatura intacta:
  - QR PIX vale para cobranças `PIX`, `BOLETO` (híbrido) e `UNDEFINED`; linha
    digitável para `BOLETO`/`UNDEFINED`; `payWithCreditCard` exige `CREDIT_CARD`
    (documentação Asaas). Só quando a forma disponível não aceita o meio, troca o
    `billingType` da cobrança (`PUT /payments/{id}`; pendente/vencida).
  - Toda operação: lock por fatura (409), consulta a cobrança no provider antes
    de decidir (resolve trocas incertas), bloqueia fatura paga/cancelada/estornada.
  - Cartão: valida consentimento/dados ANTES de trocar a forma; cartão salvo (token)
    ou cartão só desta fatura (enviado direto, nada é guardado). Recusa → restaura
    a forma anterior (`method_restored`). Timeout/análise → "em verificação":
    nenhuma nova tentativa nem troca por 10 min (`VERIFICACAO_MINUTOS`) ou até o
    provider responder; a reconciliação libera só depois da janela.
  - Falha/timeout na troca de forma: a forma anterior continua; nada é recriado.
- Instruções de pagamento consultam o provider no máximo a cada 30s por fatura;
  a tela acompanha por até 5 min enquanto aberta (sem polling contínuo).
- Inadimplência: `CheckTenantSubscription` devolve 403 `subscription_inactive`
  (diferente de 403 de permissão e de 401). O SPA reavalia `billing/status`: dono
  vê só Faturas (outras URLs redirecionam), equipe vê aviso para falar com o dono;
  ao confirmar o pagamento o painel volta sem novo login. A política da vitrine
  pública e do `ResolveTenant` não mudou.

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
  bloqueadas se excederem o novo limite. No autoatendimento do dono, o
  rebaixamento só passa com o uso já dentro dos limites do plano novo.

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

**Grátis ↔ pago:** ir para um plano grátis **encerra** a recorrência no Asaas
(`DELETE /subscriptions/{id}`, que remove junto as cobranças pendentes/vencidas;
as faturas locais em aberto viram `cancelled` pelo mesmo synchronizer do webhook)
e vale na hora: a assinatura fica `active`, sem id remoto (também no trial, para o
fim do teste não a deixar em atraso). Sair do grátis para um pago fora do trial
reinicia o período em hoje: a 1ª mensalidade vence no dia e o pagamento confirmado
estende o período. No trial, a troca mantém o teste e a recorrência nasce no fim
dele com o preço do plano novo.

**Rebaixamento agendado:** rebaixar (valor menor) com período pago em curso
(`active`, plano atual pago, `current_period_end` futuro) não vale na hora:
`SaasBillingManager::scheduleDowngrade` grava `pending_saas_plan_id` +
`pending_plan_effective_at` (= fim do período) e já leva o valor novo ao Asaas com
`updatePendingPayments=true` — a mensalidade já emitida para o próximo período
baixa junto (a fatura local espelha o valor). Para plano grátis, a recorrência é
encerrada no agendamento (o Asaas remove as cobranças em aberto). Até a data, o
plano atual continua valendo; a partir dela `PlanFeatureManager` já usa o plano
agendado e o `saas:process-subscription-lifecycle` grava a troca
(`applyScheduledChange`). `cancelScheduledChange` (Faturas › "Manter o plano",
`DELETE /api/billing/plan/scheduled`) devolve o valor ao Asaas (pendentes
inclusive) ou recria a recorrência a partir do fim do período. Com troca agendada,
`reconcilePlan` espera o valor do plano agendado, outro plano só depois de cancelar
(`scheduled`) e novos profissionais/acessos respeitam o menor limite entre os dois
planos (`UsageLimitManager::motivoTrocaAgendada`). Fora desse caso, valor menor
numa troca imediata também atualiza as cobranças pendentes.

**Autoatendimento do dono (Faturas › Trocar plano):** `GET /api/billing/plans` e
`POST /api/billing/plan { saasPlanId }` (só dono; `SaasPlanChangeService`). A lista
traz, calculado no servidor, o efeito na cobrança, os recursos perdidos, avisos e
bloqueios. Regras: só com a mensalidade em dia (trial/ativa e sem fatura vencida —
senão `overdue`); o uso atual de profissionais ativos e acessos precisa caber nos
limites do plano novo (`over_limit`) — clientes acima do limite só geram aviso (os
atuais continuam; novos cadastros ficam bloqueados); plano pago cobrado na hora exige
dados de cobrança completos (`missing_billing_data`); planos sob consulta são
contratados com a AW Code (`price_on_request`). Lock por tenant contra clique
duplo; erro do provider vira mensagem genérica (`provider_error`, 503) e nada muda.
Auditoria `plan_changed` com `actor_type=tenant_owner`.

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
SAAS_BILLING_HTTP_TIMEOUT=20           # segundos por chamada ao Asaas
SAAS_BILLING_HTTP_CONNECT_TIMEOUT=5
SAAS_BILLING_ASAAS_MESSAGE_NOTIFICATIONS=false  # false: desliga WhatsApp/SMS/ligação do Asaas ao dono
```

> **Operação:** queue worker + `schedule:run` obrigatórios (lifecycle e
> reconciliação) — ver [deployment.md](deployment.md).

## Fora de escopo (por decisão)

Split, pró-rata, multa/juros, PIX Automático, nota fiscal, múltiplas moedas,
impostos, carteira interna. Exclusão do cartão salvo sem trocar a forma ainda não
existe (trocar para PIX/boleto mantém o token guardado, sem uso).
