# Pagamentos (cliente → barbearia)

Domínio financeiro do **fluxo A**: o cliente paga a barbearia (corte, barba, sinal
de reserva). É **separado** do billing do SaaS (barbearia → plataforma), que vive
em `saas_plans`/`saas_subscriptions` e será tratado depois. `payments` **não**
representa mensalidade de SaaS.

## Arquitetura

```
Agendamento → Tenant → PaymentManager → PaymentAccount → PaymentProvider → Asaas
```

- **`PaymentManager::for($tenant)->createPixPayment($agendamento)`** — ponto único
  de decisão de conta/provider. Nenhum `if ($provider === 'asaas')` espalhado.
- **`PaymentProvider`** (interface) — `createPixPayment`, `findPayment`,
  `cancelPayment`, `refundPayment`. Primeiro provider: **`AsaasPaymentProvider`**.
  Mercado Pago/Stripe entram como novas implementações, sem tocar o domínio.
- **`PaymentAccount`** (por tenant) — conta de recebimento. `access_token` cifrado
  e nunca exposto; `provider_account_id` (wallet/subconta) para o split futuro. Um
  tenant nunca usa a conta de outro (isolamento por `tenant_id` + global scope).
- **`Payment`** — histórico financeiro. Valores em `decimal` (nunca float);
  `platform_fee`/`net_amount` já preveem split. Status via enum `PaymentStatus`
  (`pending|paid|failed|cancelled|expired|refunded`).

## Conexão da conta pelo dono

O próprio dono conecta a conta Asaas em **Configurações › Integrações** (só o
dono; o plano SaaS precisa incluir pagamento online):

```
POST  /api/configuracoes/pagamento/conta   { apiKey }        → conectar / trocar
PATCH /api/configuracoes/pagamento/conta   { pix?, cartao? } → formas aceitas
```

`AsaasAccountConnector` (chamadas em `Providers/AsaasAccountApi`):

1. confere o ambiente pelo prefixo da chave (`_hmlg_` = Sandbox, `_prod_` =
   produção) e valida a chave em `GET /wallets` (401/403 → mensagem para o dono);
2. lê nome/e-mail da conta (`/myAccount/commercialInfo`) e se há chave Pix ativa
   (`/pix/addressKeys`) — sem chave Pix, o PIX nasce desligado;
3. cria (ou atualiza, se já existir para a mesma URL) o **webhook da conta**:
   `POST {APP_URL}/api/webhooks/payments/asaas/{payment_account_id}` com um
   `authToken` aleatório só desta conta (`payment_accounts.webhook_token`, cifrado);
4. só então grava a conta como `active`. Qualquer falha antes disso não grava nada.

Mesma conta (mesmo `walletId`) → atualiza o registro. Conta diferente → registro
novo; a anterior fica `inactive` e **mantém a chave**, porque pagamentos, clientes,
cartões e recorrências dela continuam ligados a ela (estorno e conferência). A
resposta nunca traz a chave nem o token. Cartão também habilita a venda dos planos
de assinatura (`MembershipManager` exige `credit_card_enabled`).

`APP_URL` precisa ser a origem pública HTTPS do ambiente: é ela que vai para o
webhook cadastrado no Asaas.

## Sinal de reserva (por tenant)

Colunas em `tenants`: `online_payment_enabled`, `require_deposit`, `deposit_type`
(`fixed|percentage`), `deposit_value`, `auto_confirm_after_payment`,
`payment_expiration_minutes`. O cálculo (total / sinal fixo / sinal percentual)
fica em `TenantPaymentPolicy::chargeableCents()` — em centavos, com arredondamento
ao centavo.

## Fluxo PIX

```
Cliente agenda → (tenant exige pagamento) → PaymentManager cria cobrança PIX
→ QR Code / copia-e-cola (PaymentResource) → Cliente paga → Webhook → Payment=paid
→ (auto_confirm) Appointment=confirmed → WhatsApp de confirmação
```

O agendamento vai para `aguardando_pagamento` ao criar a cobrança e, quando pago
com `auto_confirm_after_payment`, para `confirmado`. O estado financeiro vive em
`payments`, não no agendamento.

## Webhook (fonte da verdade)

- Conta conectada pelo dono: `POST /api/webhooks/payments/asaas/{conta}`, header
  `asaas-access-token` == token **daquela conta** (`VerifyAsaasAccountWebhook`,
  fail-closed). O evento só alcança pagamentos e recorrências do tenant dono da
  conta, e a deduplicação é separada por conta — o token de uma barbearia não mexe
  em nada de outra.
- Rota **global** (fora do ResolveTenant): `POST /api/webhooks/payments/asaas`
  (conta da plataforma / contas antigas, token `ASAAS_WEBHOOK_TOKEN`).
- O tenant é resolvido pelo **próprio pagamento** (`provider_payment_id` →
  `Payment` → `tenant_id`), nunca por subdomínio.
- Controller enxuto → `AsaasWebhookHandler`.
- **Autenticação**: header `asaas-access-token` == `ASAAS_WEBHOOK_TOKEN`
  (`VerifyAsaasWebhook`, fail-closed). O frontend **nunca** declara um pagamento
  como pago.
- **Idempotência**: `payment_webhook_events` com `UNIQUE(provider, dedup_key)`
  (id do evento do provider ou hash do conteúdo). Evento repetido não reprocessa.
- **Concorrência**: transação + `lockForUpdate` no `Payment` + guarda de estado
  (`pending → paid` só uma vez).

## Persistência de Customer no provider

Para não recriar o "customer" no provider a cada cobrança, o vínculo é guardado em
**`customer_payment_profiles`** (multi-provider, isolado por tenant):

```
Cliente ── CustomerPaymentProfile ── PaymentAccount ── customer no Asaas
```

`UNIQUE(tenant_id, cliente_id, payment_account_id, provider)` impede duplicar o
vínculo. Ao cobrar, o `PaymentManager`:
1. procura um profile existente → **reutiliza** o `provider_customer_id`;
2. se não houver, cria o customer no provider e **persiste** o profile
   (corrida tratada pelo UNIQUE — o segundo processo reaproveita o vencedor);
3. se o provider disser que o customer remoto não existe mais, **recria/reassocia**
   uma vez e refaz a cobrança.

Um mesmo cliente pode ter profiles distintos por provider (Asaas / Mercado Pago /
Stripe) sem alterar a tabela `clientes`.

## Reconciliação ativa (não depende só do webhook)

```
Scheduler (payments:reconcile-pix) → acha PIX pending elegíveis → dispatch Jobs
→ Queue → PaymentManager consulta o Asaas → PaymentStatusSynchronizer → estado local
```

- O **Scheduler não faz HTTP**: só encontra e despacha; quem consulta o provider é
  o Job (`ReconcilePixPayment`), na fila.
- **Elegíveis**: `method=pix`, `status=pending`, `provider_payment_id != null` e
  dentro de `PAYMENT_RECONCILIATION_WINDOW_HOURS` (default 24h). `paid`, `cancelled`,
  `refunded`, `expired` **não** entram.
- **Falha de comunicação ≠ pagamento falho**: se o Asaas estiver indisponível, o
  Job **não** marca `failed` — lança e a fila retenta (backoff limitado); o
  pagamento continua `pending`.

## Regra única de transição (webhook + reconciliação)

Webhook e reconciliação **compartilham** o `PaymentStatusSynchronizer` — não há
duas implementações para `pending → paid`. Ele concentra idempotência, update do
`Payment`, `paid_at`, o disparo de `PaymentPaid` e (por consequência) a confirmação
do agendamento e as notificações. Protegido por **transação + `lockForUpdate` +
guarda de estado**: se webhook e reconciliação detectarem o mesmo pagamento ao
mesmo tempo, o resultado é **uma** transição e **um** `PaymentPaid`.

## Eventos (desacoplamento)

```
PaymentCreated → SendPaymentInstructions (WhatsApp, via fila)
PaymentPaid    → ConfirmAppointment → (AppointmentConfirmed → WhatsApp da Fase D)
```

`PaymentManager`/webhook não falam com a Meta diretamente.

## Variáveis de ambiente (sandbox)

```
PAYMENT_PROVIDER=asaas
ASAAS_ENVIRONMENT=sandbox        # sandbox | production
ASAAS_API_KEY=                   # fallback de plataforma (subconta/split futuro)
ASAAS_WEBHOOK_TOKEN=             # header asaas-access-token do webhook
PAYMENT_RECONCILIATION_WINDOW_HOURS=24   # janela da reconciliação ativa de PIX
# credenciais por tenant ficam (cifradas) em payment_accounts.access_token
```

> **Operação:** a reconciliação exige o **cron** (`schedule:run`) e um **queue
> worker** rodando — ver [deployment.md](deployment.md).

Nenhuma credencial é commitada. Contas conectadas pelo dono recebem o webhook
automaticamente; só a conta da plataforma (fallback `ASAAS_API_KEY`) precisa do
webhook global `POST /api/webhooks/payments/asaas` com o mesmo token.

## Extrato do cliente (`GET /api/cliente/extrato`)

Área do cliente → Conta → **Extrato de pagamentos** (`/conta/extrato`). Só o
próprio cliente (token de `Cliente`; equipe recebe 403), no tenant atual. Reúne,
em ordem cronológica e paginado (20 por página, filtro `tipo=todos|servicos|
assinatura|presencial|estornos`):

- **serviços pagos pelo app** — `payments` do cliente (PIX/cartão), inclusive
  pendentes/expirados para referência;
- **mensalidades da assinatura** — `assinatura_cobrancas`, gravadas pelo webhook
  (`PAYMENT_CREATED/UPDATED/CONFIRMED/RECEIVED/OVERDUE/DELETED/REFUNDED`, recusa de
  cartão) via `MembershipChargeRecorder` (idempotente por `provider_payment_id`,
  sem regredir paga → vencida; estorno definitivo; snapshot do nome do plano);
- **atendimentos pagos no balcão** — comandas fechadas com pagamento (formas
  divididas em `partes`);
- **estornos** — lançamento de entrada na data do estorno.

Resumo dos últimos 12 meses: pago, estornado, líquido e em aberto (só pagos entram
nos totais).

**Painel:** `GET /api/clientes/{cliente}/extrato` (mesma resposta) para dono,
gerente e recepção (papéis do caixa; barbeiro 403; cliente de outro tenant 404).
Aparece em Clientes → perfil → **Extrato financeiro**. Nunca expõe ids do provider, QR/copia e cola ou tokens.

**Backfill (uma vez por ambiente):** `php artisan memberships:sync-charges
[--tenant=]` lê do Asaas (só GET) as cobranças das assinaturas já existentes e
registra o histórico; idempotente. Não é agendado — o webhook mantém daí em diante.

## Não implementado nesta fase (por decisão)

- **Cartão/boleto**: a abstração suporta (`PaymentMethod`), mas só PIX foi feito.
- **Split/comissão**: `platform_fee`/`net_amount` já preveem; usaremos o split
  nativo do provider quando implementarmos. Sem wallet própria, sem repasse manual.
- **SaaS billing**: continua em `saas_*`, fora deste domínio.
- **Template `payment_instructions`**: precisa ser criado/aprovado na Meta antes do
  envio real (ver [whatsapp-templates.md](whatsapp-templates.md)).
