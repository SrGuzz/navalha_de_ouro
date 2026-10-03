# E2E de UI (Playwright) — Fase J

E2E de **UI real** contra um ambiente **servido** (homologação ou a stack local
completa: Nginx + API + SPA). O fluxo de UI e o multi-tenancy são reais;
dependências financeiras/Meta usam Sandbox/test doubles.

> Estes testes **não** rodam no `vitest` (a pasta `e2e/` é excluída e os arquivos
> usam a extensão `.e2e.ts`). Rodam só no Playwright.

## Instalação (fora do `npm ci` normal)

Playwright não está nas dependências para não pesar o build/CI padrão:

```bash
npm i -D @playwright/test
npx playwright install chromium
```

## Executar

```bash
E2E_BASE_URL=https://app.hml.seudominio.com.br \
E2E_TENANT_BASE=hml.seudominio.com.br \
E2E_OTP_CODE=000000 \
npx playwright test
```

Variáveis (nada hardcoded):
| Env | O quê |
|-----|-------|
| `E2E_BASE_URL` | origem do onboarding/app |
| `E2E_TENANT_BASE` | domínio-base dos tenants (`hml.seudominio.com.br`) |
| `E2E_OTP_CODE` | código OTP fixo do sandbox/test double |
| `E2E_TENANT_SUB` | subdomínio de tenant pré-preparado (payment/reminder) |

## Cenários
- `main-flow.e2e.ts` — onboarding → OTP → tenant → primeiros passos → serviço →
  barbeiro → booking_ready → agendamento público → confirmação (item 14).
- `payment.e2e.ts` — PIX exigido → criado → confirmado por webhook Sandbox →
  agendamento confirmado (item 15).
- `pwa.e2e.ts` — PWA por subdomínio (manifesto, service worker, instalação,
  offline, Cache Storage). Seguro contra HML; ver `docs/pwa.md`.
- `reminder.e2e.ts` — ação de remarcar (base do lembrete); a parte
  scheduler/queue/Meta é coberta no backend e verificada via
  `whatsapp_messages`/`ops:status` (item 16).

## Notas
- Os seletores seguem o markup atual do SPA; se o build divergir, ajuste os
  textos/labels. Prefira `getByRole`/`getByLabel`.
- OTP: em produção chega por WhatsApp; em sandbox use um código fixo/test double.
- Pagamento/lembrete pressupõem setup prévio (conta Asaas sandbox ativa, PIX
  habilitado, agendamento existente) — faça via seed/painel antes de rodar.
