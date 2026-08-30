# Melhorias futuras (backlog pós-homologação)

Itens de **produto** deliberadamente adiados. **Não** implementar durante a Fase
J.B (homologação = sem features novas). Cada um vira uma fase/PR próprio, com
testes. Atividades da J.B em si: [hml-test-plan.md](hml-test-plan.md) e
[go-live-checklist.md](go-live-checklist.md).

---

## 1. WhatsApp — botões "Confirmar" / "Cancelar" no template (caminho A)

**O quê:** transformar a confirmação (`appointment_confirmation`, e talvez o
`appointment_reminder`) num template com **botões de resposta rápida** (Quick
Reply) — o cliente toca em **Confirmar** ou **Cancelar** e a ação acontece pelo
próprio WhatsApp.

**Por que está adiado:** é feature nova e, principalmente, **muda um princípio de
projeto**: hoje o webhook do WhatsApp **nunca altera agendamento** (Fase D). Aqui
ele passaria a mutar. Precisa de fase dedicada + testes.

**Onde mexe (3 camadas):**
1. **Template na Meta** (WhatsApp Manager): adicionar componentes *Quick Reply*
   ("Confirmar", "Cancelar"). **Reenvia para aprovação** (sai de "ativo" até
   reaprovar).
2. **Payload de envio** — [`MetaWhatsAppProvider::components()`](../app/Support/WhatsApp/Providers/MetaWhatsAppProvider.php)
   hoje só monta o `body`. Passaria a incluir um componente `button`
   (`sub_type: quick_reply`, `index`, `parameters: [{type: payload, payload: <id do agendamento>}]`)
   para saber **qual** reserva o cliente tocou. O id do agendamento vira o payload
   dinâmico do botão.
3. **Webhook** — [`WhatsAppWebhookHandler`](../app/Support/WhatsApp/WhatsAppWebhookHandler.php)
   passaria a interpretar a mensagem de **button reply** (inbound `type=button`),
   extrair o payload (id do agendamento) e **confirmar/cancelar** o agendamento.

**Cuidados obrigatórios (senão vira brecha):**
- **Autorização por telefone**: só agir se o `recipient`/remetente for o telefone
  do cliente **dono daquele agendamento** (escopado ao tenant). Nunca confiar só
  no payload.
- **Idempotência**: toque duplicado / reentrega do webhook não pode confirmar ou
  cancelar duas vezes (dedup por `whatsapp_messages`/estado do agendamento).
- **Respeitar as políticas do tenant** (Fase I.1): `allow_cancellation`,
  `cancellation_limit_hours` — cancelar pelo botão obedece as mesmas regras do
  cancelamento pelo cliente.
- **Auditoria**: registrar a ação (quem/quando/qual agendamento).
- **Tenant/context**: resolver o tenant como o handler já faz (por
  `phone_number_id`/conversa), com `withoutGlobalScope` só onde já é o padrão.

**Testes que a fase precisa ter:** toque em Confirmar → status confirmado; toque
em Cancelar → cancelado respeitando limite de horas; telefone que não é dono →
ignorado; reentrega do webhook → idempotente; template com botões aprovado.

---

## 2. WhatsApp — botão de link "Gerenciar agendamento" (caminho B, mais simples)

Alternativa de baixo risco ao item 1: adicionar **um botão CTA de URL**
("Gerenciar agendamento") que leva o cliente à **página dele no app**
(`<tenant>.dominio/…`), onde **confirmar/cancelar/remarcar já existe** (Fase I.1).
- Muda **só o template** (+ reaprovação). **Não** mexe no webhook nem cria mutação
  por mensagem.
- Entrega quase o mesmo valor com muito menos risco — candidato a fazer **antes**
  do caminho A (ou no lugar dele).

---

## 3. Reconciliação de PIX resiliente a tenant sem conta ativa

**Problema observado (HML, gate 15):** `App\Jobs\ReconcilePixPayment` lança
`PaymentNotConfiguredException` quando o tenant do pagamento **não tem
`payment_accounts` ativa**. O comando `payments:reconcile-pix` (scheduler, a cada
5 min) repesca pagamentos `pending` e re-despacha o job, que falha de novo →
**acúmulo em `failed_jobs`** (16 falhas vistas em HML por um pagamento de teste do
tenant `imperial`, que não tinha conta).

**Por que importa:** em operação normal o pagamento só nasce com conta ativa
(o `PaymentManager` checa), mas se um tenant **desativar a conta** deixando um PIX
pendente, cai nesse loop de falhas repetidas.

**Hardening sugerido (escolher um):**
- Em `ReconcilePendingPixPayments` (seleção): **pular** pagamentos cujo tenant não
  tem conta ativa — não despacha o job.
- OU em `ReconcilePixPayment` (job): tratar "sem conta ativa" como **estado
  terminal** (marcar o pagamento como `failed`/`expired` ou só logar e retornar),
  em vez de lançar exceção que vai para `failed_jobs` a cada ciclo.
- Idempotente, escopado ao tenant, sem afetar tenants com conta ativa.

**Teste:** pagamento `pending` de tenant sem conta → reconciliação **não** gera
`failed_jobs`; pagamento de tenant com conta → reconcilia normal.

---

## 4. Onboarding com OTP + envio real de WhatsApp (gates 7 e 14 da J.B) — bloqueado por CNPJ

**Contexto:** os templates de agendamento (`appointment_confirmation/reminder/
cancelled`) já estão **aprovados** na Meta e o webhook GET/HMAC está fail-closed.
Mas dois gates da homologação ficam **pendentes** porque dependem de **WhatsApp
Business verificado**, o que exige **verificação de negócio na Meta (CNPJ)** — que
ainda não existe:

- **Gate 7 — Onboarding/handoff completo:** o cadastro público exige **OTP por
  WhatsApp** (verificação de telefone). Precisa do template `phone_verification`
  (categoria Authentication) + número/credenciais de produção. `plans` e
  `subdomain/check` já foram validados; falta o OTP e o handoff cross-domain
  ponta a ponta.
- **Gate 14 — Envio real de WhatsApp:** validar confirmação/lembrete/cancelamento
  chegando ao cliente (status sent/delivered) só com número de teste e ciente do
  custo; em produção depende do WABA verificado.

**Quando destravar (após ter CNPJ):**
1. Verificar o negócio na Meta (Business Manager) e o número de produção.
2. Criar o template **`phone_verification`** (`{{1}}` = código).
3. Preencher os secrets `META_WHATSAPP_*` no Northflank.
4. Rodar: OTP no onboarding → cria tenant → handoff autenticado; e um envio real
   de confirmação com número de teste.

> Enquanto isso, o resto do produto funciona: o app registra a tentativa em
> `whatsapp_messages` como `failed`/`not_configured` sem quebrar nada.

---

## 5. SaaS Billing — conversão trial→pago não inicia a cobrança remota (Asaas) — ✅ RESOLVIDO (Fase K)

> **Status: implementado na Fase K.** O gatilho passou a ser o próprio
> `subscribe()` de plano pago: ele cria a assinatura recorrente no Asaas na
> hora (com a 1ª cobrança agendada para o fim do trial, `nextDueDate =
> trial_ends_at`), sem cobrança imediata. A criação é idempotente e segura a
> concorrência (`SaasBillingManager::ensureRemoteSubscription`: lock + reuso por
> `externalReference` + remote-first com auditoria `subscription_activation_desync`),
> a fatura tem fonte única (`SaasInvoiceRegistrar`, usado por webhook **e**
> reconciliação, sem duplicar) e a reconciliação recorrente
> (`reconcileSubscriptionInvoices` + `ReconcileSaasSubscriptionInvoices`,
> despachado por `saas:reconcile-invoices`) recupera cobranças cujo webhook de
> criação se perdeu. A conversão trial→ativo continua acontecendo **só** com o
> pagamento (webhook/reconciliação). Auditoria: `remote_subscription_created`,
> `remote_subscription_creation_failed`, `subscription_activation_desync` (nunca
> secrets). O texto abaixo fica como registro do achado original.
>
> **Fase K.1 (validação):** (a) infra do lock confirmada — HML usa
> `CACHE_STORE=database`; o `DatabaseStore` implementa `LockProvider` e a migration
> `0001_01_01_000001_create_cache_table` cria `cache`+`cache_locks`; `Cache::lock()`
> testado ao vivo contra Neon Postgres (adquire, bloqueia concorrente, cria/remove
> a linha em `cache_locks`). (b) `findSubscriptionByExternalReference` agora
> considera o ESTADO remoto: só reaproveita assinatura ACTIVE/não-deletada; uma
> cancelada NÃO é ressuscitada — audita `remote_subscription_stale_ignored` e
> recria. (c) suíte executada de verdade (PHP 8.5): 20/20 Fase K, 58/58 SaaS,
> full-suite verde exceto 3 falhas pré-existentes não relacionadas (agendamento
> "sem preferência" + trusted proxy). E2E no Asaas Sandbox segue **BLOCKED**
> (credencial só no Northflank; webhook exige o ambiente HML; sem acesso ao branch
> hml para verificação).

**Achado (HML, gate 16):** ao assinar um plano pago via Platform Admin, o
`SaasBillingManager::subscribe()` cria a assinatura **local** em `trialing` — todo
plano pago recebe o `fallback_trial_days` (=7), já que os planos do `hml` têm
`trial_days=0`. A chamada remota que cria a assinatura no Asaas
(`criarAssinaturaRemota` → `provider->createSubscription`) **só roda quando o
status NÃO é `trialing`** (subscribe de plano pago sem trial). E o comando
`saas:process-subscription-lifecycle` faz **apenas** transições por tempo
(`trialing→past_due→suspended`) — **não** cria a assinatura remota ao fim do trial.

**Consequência:** no fluxo atual, uma assinatura de plano pago **nunca gera a
assinatura recorrente no Asaas** (fica sem `provider_subscription_id`, sem
`saas_invoices`, sem webhook). Não há caminho vivo para **de fato cobrar** o
tenant → o gate 16 (parte externa Asaas) não é validável ponta a ponta.
`criarAssinaturaRemota` está referenciado **só** em `subscribe()` (nenhum outro
gatilho).

**A resolver antes de cobrança real:** definir o gatilho da recorrência — ex.: ao
fim do trial, em vez de (ou além de) `past_due`, chamar `criarAssinaturaRemota`
para iniciar a assinatura no Asaas; ou um fluxo explícito de "ativar/pagar". Só
então a `SAAS_BILLING_ASAAS_API_KEY` é exercida. **As credenciais já estão nos
secrets do Northflank** — o que falta é o gatilho de código, não a config.

---

## 6. Outros itens já registrados (deferidos em fases anteriores)

Referência rápida — detalhes nos docs citados:
- **Google OAuth no onboarding** — adiado na Fase H (não bloqueante).
- **E2E de UI completo (Playwright)** — scaffold pronto (`src/frontend/e2e/`),
  execução contra o ambiente servido pendente (gate 17 da homologação).
- **Rotação do `META_APP_SECRET` com dois segredos** (sem janela de indisponibilidade)
  — hoje é segredo único ([deployment.md](deployment.md)).
- **Wildcard domain/TLS no Northflank** — depende de sair do free tier (Developer
  Sandbox não habilita wildcard redirect) ([northflank-hml.md](northflank-hml.md) §7).
- **Storage S3** — só quando houver upload persistente ou 2+ instâncias
  ([production-runbook.md](production-runbook.md) → Uploads/Storage).
- **Formato da hora `{{5}}` (`14h` → `14:00`)** — ajuste pequeno no backend (como
  o parâmetro é montado em `WhatsAppManager::parametros()`), caso se prefira `HH:MM`.

> Fora de escopo permanente (decisão do produto): cartão, boleto, split, Embedded
> Signup, múltiplas unidades, domínio personalizado, impersonação, cupons.
