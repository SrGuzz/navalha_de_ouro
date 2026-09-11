# Plano de testes de Homologação (Fase J.B)

Roteiro único para validar o HML no Northflank. Cada gate tem **objetivo**, **como
testar** (comando/curl/passos) e **resultado esperado**. Marque o status conforme
validar. Complementa [go-live-checklist.md](go-live-checklist.md) (checklist
resumido) e [northflank-hml.md](northflank-hml.md) (infra).

**Ambiente atual:** domínio `albert.dev.br` · `TENANT_DOMAIN=albert.dev.br` ·
banco = branch Neon `hml`.
Hosts registrados: `app.albert.dev.br`, `navalha.albert.dev.br`.
Conta de teste: tenant `navalha` · dono `dono@navalha.com.br` / `senha1234`.

**Legenda:** ✅ PASS · ⏳ PENDENTE (dá pra rodar agora, ainda não validado) ·
⛔ BLOCKED (depende de credencial/config externa).

## Quadro-resumo

| # | Gate | Status | Como (resumo) |
|---|------|--------|----------------|
| 1 | DNS | ✅ | `dig +short navalha.albert.dev.br` |
| 2 | TLS | ✅/⏳ | `curl -I https://navalha.albert.dev.br/api/health` + redirect HTTP→HTTPS |
| 3 | Web (SPA+API) | ✅/⏳ | `/`,`/admin`→SPA; `/api/health`→JSON |
| 4 | TenantResolver | ✅ | login em `navalha` resolve o tenant certo |
| 5 | Isolamento | ⛔→⏳ | precisa do 2º tenant (`imperial`) registrado |
| 6 | Auth | ✅ | `POST /api/auth/login` → 200 + token; senha errada → 422; rate limit |
| 7 | Onboarding/handoff | ⛔ | OTP depende da Meta |
| 8 | Platform Admin | ⏳ | `app.albert.dev.br/platform` (rota independe de host) |
| 9 | Neon | ✅ | `migrate:status` no branch hml |
| 10 | Concorrência | ⏳ | 2 POST paralelos no mesmo horário → 1 ok, 1 recusado |
| 11 | Worker | ⏳ | enfileira job + `ops:status` (queue_pending/failed_jobs) |
| 12 | Scheduler | ⏳ | `ops:status` → `scheduler_ok`/heartbeat recente |
| 13 | Health/ops | ✅ | `/api/health`, `/api/health/ready`, `ops:status` |
| 14 | Meta WhatsApp | ⛔ | credenciais + webhook + templates aprovados |
| 15 | Asaas Payments | ⛔ | PaymentAccount ativa + webhook sandbox |
| 16 | SaaS Billing | ✅ | recorrência real + webhook + reconciliação idempotente no Asaas Sandbox |
| 17 | Playwright | ⏳ | `npx playwright test` contra o host público |
| 18 | Backup/restore | ⏳ | `pg_dump` do hml → restore em branch de teste |
| P | Proxy (XFF/host/secure) | ✅ | `/api/diagnostics/request` (com `DIAGNOSTICS_TOKEN`) |

---

## 1. DNS ✅
**Como:**
```bash
dig +short navalha.albert.dev.br
dig +short app.albert.dev.br
```
**Esperado:** resolvem para o alvo Northflank (`*.albert.dev.br.srgu-td7d.dns.northflank.app`).
(Já comprovado indiretamente: o login em `navalha.albert.dev.br` respondeu.)

## 2. TLS ✅ / ⏳ redirect
```bash
curl -I https://navalha.albert.dev.br/api/health      # 200, TLS válido
curl -sI http://navalha.albert.dev.br/ | grep -i location   # deve redirecionar p/ https
```
**Esperado:** certificado válido (sem aviso), HTTP→HTTPS (301/308).

## 3. Web — single-service SPA + API ✅ / ⏳
```bash
curl -s https://navalha.albert.dev.br/ | grep -o '<div id="root">'   # SPA
curl -s -o /dev/null -w "%{http_code}\n" https://navalha.albert.dev.br/admin   # 200 (SPA)
curl -s https://navalha.albert.dev.br/api/health                     # {"status":"ok"}
curl -s -o /dev/null -w "%{http_code}\n" https://navalha.albert.dev.br/api/naoexiste # 404 JSON
```
**Esperado:** `/` e `/admin` servem o SPA; `/api/*` cai no Laravel; rota /api inexistente → 404 JSON.

## 4. TenantResolver ✅
**Como:** logar em `navalha.albert.dev.br/admin` (ver gate 6) e confirmar que os
dados (serviços/barbeiros/agenda) são só do tenant `navalha`.
**Esperado:** o Host `navalha.…` resolve o tenant `navalha`; dados isolados.

## 5. Isolamento entre tenants ⛔→⏳
**Pré-requisito:** registrar um 2º tenant real (ex.: `imperial.albert.dev.br` —
CNAME no registro.br + custom domain no Northflank + tenant `imperial` no banco).
**Como (depois):** logado como dono de `navalha`, tentar acessar recursos de
`imperial` trocando IDs/URLs:
```bash
# token de navalha (ver gate 6) tentando ler um agendamento/cliente de imperial:
curl -s -o /dev/null -w "%{http_code}\n" \
  -H "Authorization: Bearer <TOKEN_NAVALHA>" \
  https://navalha.albert.dev.br/api/agendamentos/<ID_DO_IMPERIAL>
```
**Esperado:** **404/403** sempre; nenhum dado de `imperial` retorna (TenantScope).
Repetir para clientes, serviços, barbeiros, settings, payments, whatsapp,
schedule-exceptions.

## 6. Auth ✅
```bash
# sucesso
curl -s -X POST https://navalha.albert.dev.br/api/auth/login \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"email":"dono@navalha.com.br","password":"senha1234"}'      # 200 + token

# senha errada
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://navalha.albert.dev.br/api/auth/login \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"email":"dono@navalha.com.br","password":"errada"}'          # 422

# rate limit (11 tentativas seguidas → 429 na última)
for i in $(seq 1 11); do curl -s -o /dev/null -w "%{http_code} " -X POST \
  https://navalha.albert.dev.br/api/auth/login -H "Content-Type: application/json" \
  -d '{"email":"x@x","password":"y"}'; done; echo
```
**Esperado:** 200+token; 422 na senha errada; `429` ao estourar `RATE_LIMIT_LOGIN`.

## 7. Onboarding / handoff ⛔ (OTP depende da Meta)
**Testável agora (sem OTP):**
```bash
curl -s https://app.albert.dev.br/api/onboarding/plans      # lista de planos
curl -s -X POST https://app.albert.dev.br/api/onboarding/subdomain/check \
  -H "Content-Type: application/json" -d '{"subdomain":"navalha"}'   # indisponível
```
**Bloqueado até a Meta:** envio/verificação de OTP e, portanto, o `register` +
handoff cross-domain completos. Ao configurar a Meta (gate 14), validar no
navegador: `app…/cadastrar-barbearia` → OTP → cria tenant → redirect autenticado
para `<sub>.albert.dev.br/admin/primeiros-passos`; handoff usado 2× → rejeitado.

## 8. Platform Admin ⏳
As rotas de plataforma independem de host (`/api/platform/*`, sem ResolveTenant),
então dá pra testar em `app.albert.dev.br` sem um subdomínio `admin` dedicado.
**Como:** acesse `https://app.albert.dev.br/platform` e faça login como
platform_admin (o fork do banco trouxe `admin@barberflow.com.br` / `senha1234`;
confirme ou crie um via `php artisan platform:create-admin` no exec do Northflank).
```bash
# platform admin OK:
curl -s -X POST https://app.albert.dev.br/api/platform/auth/login \
  -H "Content-Type: application/json" -d '{"email":"admin@barberflow.com.br","password":"senha1234"}'  # 200
# usuário de tenant tentando plataforma → negado:
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer <TOKEN_TENANT>" \
  https://app.albert.dev.br/api/platform/dashboard   # 401/403
```
**Esperado:** platform_admin acessa; usuário de tenant e usuário sem role → negado.

## 9. Neon ⏳/✅
No exec do Web Service (ou apontando o `.env` local para o host do branch hml):
```bash
php artisan migrate:status     # todas aplicadas (batch 11), nada pendente
```
**Esperado:** sem pendências; app lê/grava no branch `hml` (nunca `production`).
Não usar `migrate:fresh`.

## 10. Concorrência (Postgres real) ⏳
Dois agendamentos simultâneos no mesmo barbeiro/horário: só um pode vencer.
```bash
BASE=https://navalha.albert.dev.br
BARBEIRO=$(curl -s $BASE/api/barbeiros | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)
BODY='{"servicoNome":"Corte","barbeiroId":"'$BARBEIRO'","data":"2026-09-01","inicioMin":600,"duracaoMin":30}'
curl -s -o /tmp/a.txt -w "A=%{http_code}\n" -X POST $BASE/api/agendamentos -H "Content-Type: application/json" -d "$BODY" &
curl -s -o /tmp/b.txt -w "B=%{http_code}\n" -X POST $BASE/api/agendamentos -H "Content-Type: application/json" -d "$BODY" &
wait
```
**Esperado:** um `201` e um `422` (conflito) — **nunca** dois 201. (Confirma o
`lockForUpdate` no Postgres real, que o SQLite dos testes não reproduz.)

## 11. Worker ⏳
Gere um job e verifique o processamento. Um agendamento com `cliente_id` dispara
`AppointmentConfirmed` → job de WhatsApp (vai falhar se a Meta não estiver
configurada, mas isso **prova que o worker rodou**: sai de `jobs`, entra em
`failed_jobs`). No exec do Web Service:
```bash
php artisan ops:status --json    # queue_pending baixando; failed_jobs contabiliza
php artisan queue:failed         # lista falhas (se Meta ausente)
```
**Esperado:** a fila drena (worker ativo); reinício automático após queda (matar o
container → Northflank sobe outro).

## 12. Scheduler ⏳
```bash
php artisan ops:status           # scheduler_ok = ok e scheduler_last_run recente (<10min)
```
**Esperado:** o Cron Job `* * * * *` atualiza o heartbeat; `scheduler_ok` verde.
Validar que reminders/reconciliações são disparados ao longo do tempo.

## 13. Health / observabilidade ✅
```bash
curl -s https://navalha.albert.dev.br/api/health          # {"status":"ok"}
curl -s https://navalha.albert.dev.br/api/health/ready     # status ok + checks.database/cache=true
php artisan ops:status                                      # no exec do serviço
```
**Detecção de falha (controlado):** parar o Worker → `ops:status` mostra fila
parada; deixar o Cron parado 10min → `scheduler_ok` fica falso.

## 14. Meta WhatsApp ⛔
Depende de `META_*` reais + webhook público + **templates aprovados**.
**Como (após configurar):**
```bash
# GET verify (handshake):
curl -s "https://app.albert.dev.br/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=SEU_VERIFY&hub.challenge=123"  # → 123
# POST sem assinatura válida → 403 (fail-closed).
```
Validar no fluxo real: OTP, confirmação, lembrete, cancelamento; status
sent/delivered/failed em `whatsapp_messages`. **Se os templates não estiverem
aprovados, os envios ficam `failed`** — documentar o que fica bloqueado.

## 15. Asaas Payments (sandbox) ⛔
Pré: `PaymentAccount` ativa no tenant + `online_payment_enabled` + webhook
`/api/webhooks/payments/asaas` no painel Asaas.
**Fluxo:** agendar com sinal → PIX criado → pagar no sandbox → webhook →
`PaymentPaid` → agendamento `confirmado` → WhatsApp. Testar também a
**reconciliação** (ignorar o webhook e rodar `payments:reconcile-pix`).
**Esperado:** status muda só por webhook/reconciliação (o front nunca marca pago).

## 16. SaaS Billing (sandbox) ✅
Validado em 10/09/2026 com o tenant `Barbearia Imperial (HML)` e o plano Pro:

- assinatura local `01M1A4VTNKQYJ6TQS85G0CAYGW` vinculada à assinatura Asaas
  `sub_fjq64iliawf76eoq`;
- consulta por `externalReference` retornou exatamente **1 assinatura remota** e
  exatamente **1 ativa**, com `billingType=PIX`, ciclo mensal e valor R$ 129,90;
- a segunda cobrança real da recorrência (`pay_u3p6mfjzckae6jms`, vencimento em
  30/09/2026) foi confirmada pelo endpoint oficial de simulação do Asaas Sandbox;
- o webhook atualizou a `SaasInvoice` para `paid` e manteve a
  `SaasSubscription` em `active`, usando o mesmo `provider_subscription_id`;
- o período avançou uma única vez, de 30/09/2026 para 30/10/2026;
- duas reconciliações consecutivas mantiveram o mesmo período e a mesma
  assinatura remota, comprovando idempotência;
- pagamentos duplicados do mesmo ciclo agora ficam registrados como pagos, mas
  não renovam o período duas vezes (`duplicate_billing_cycle_ignored`).

As correções operacionais estão nos commits `82c9e0f` (reparo seguro de vínculo
remoto órfão) e `5d4dbea` (deduplicação de renovação por ciclo). O ajuste do
período histórico duplicado foi registrado no audit log como
`duplicate_billing_cycle_repaired`, sem apagar faturas nem histórico.

O ciclo temporal `past_due → grace → suspended → active` continua coberto pelos
testes automatizados e pode ser reexecutado operacionalmente com
`saas:process-subscription-lifecycle`; a recorrência e a recuperação por
pagamento foram comprovadas contra o provider Sandbox.

## 17. Playwright (E2E de UI) ⏳
```bash
cd src/frontend
npm i -D @playwright/test && npx playwright install chromium
E2E_BASE_URL=https://app.albert.dev.br E2E_TENANT_BASE=albert.dev.br npx playwright test
```
**Esperado:** `main-flow` (onboarding→tenant→booking) — bloqueia no OTP até a Meta;
`payment`/`reminder` dependem de Asaas/Meta. Ajustar seletores ao markup real
**sem** mexer em regra de negócio. Classificar cada cenário PASS/BLOCKED.

## 18. Backup / restore ⏳
```bash
# backup do branch hml (host não-pooled):
pg_dump "postgresql://neondb_owner:<senha>@ep-sweet-night-ac7v5cdu.sa-east-1.aws.neon.tech/neondb?sslmode=require" -Fc -f hml-backup.dump
# restore em um branch/DB de TESTE separado (nunca por cima do hml):
pg_restore --clean --if-exists -d "postgresql://.../neondb_test?sslmode=require" hml-backup.dump
```
**Esperado:** a app aponta para o restore e consulta os dados. (O próprio branch
`hml` já é um restore funcional de `production` — comprovado ao criá-lo.)

## P. Proxy — XFF / Host / secure ✅
Ligar `DIAGNOSTICS_TOKEN` temporariamente e:
```bash
curl -s https://app.albert.dev.br/api/diagnostics/request -H "X-Diagnostics-Token: SEU_TOKEN" -H "X-Forwarded-For: 9.9.9.9"
curl -s https://navalha.albert.dev.br/api/diagnostics/request -H "X-Diagnostics-Token: SEU_TOKEN" -H "X-Forwarded-Host: imperial.albert.dev.br"
```
**Esperado (já validado 2026-08-22):** XFF forjado é sobrescrito (`ip_request`==`ip_trusted`);
`X-Forwarded-Host` forjado **não** muda o `host` (isolamento); `secure=true`.
**Depois: remover `DIAGNOSTICS_TOKEN`** (endpoint volta a 404).

---

## Ordem sugerida
Infra (1→4, 13, P) → segurança/tenancy (5, 6, 8, 10) → processos (11, 12, 9) →
integrações (14, 15, 16) → E2E (17) → resiliência (18). Registre PASS/BLOCKED em
cada gate; nada de feature nova até a J.B fechar.
