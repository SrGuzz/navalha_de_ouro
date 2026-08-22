# Configuração inicial e gestão do tenant (Fase I)

Depois do onboarding (Fase H), a barbearia recém-criada precisa se configurar até
ficar **pronta para receber agendamentos**. Esta fase entrega a prontidão
derivada dos dados, o cálculo de disponibilidade no backend, as exceções de
agenda, as regras de agendamento/pagamento/WhatsApp e a auditoria de mudanças
sensíveis. Nada aqui é um wizard rígido — é um checklist que reflete o estado
real do banco.

## Prontidão (`TenantReadinessService`)

Fonte ÚNICA do "quão pronto está o tenant" — `App\Support\Tenant\TenantReadinessService`.
Tudo é **derivado dos dados** (nunca de flags gravadas pelo frontend):

| check | como é derivado |
|---|---|
| `profile_configured` | `nome` e `whatsapp` preenchidos |
| `has_active_service` | existe `Servico` com `ativo = true` (escopado) |
| `has_active_barber` | existe `Barbeiro` com `ativo = true` (escopado) |
| `schedule_configured` | algum dia de `tenants.horarios` com `aberto = true` |
| `whatsapp_ready` | modo `platform` → sempre; modo `tenant` → `WhatsAppAccount` ativa |
| `payment_ready` | pagamento online desligado → sempre; ligado → `PaymentAccount` ativa |
| `booking_ready` | `has_active_service && has_active_barber && schedule_configured` |

**Obrigatório × opcional:** para receber agendamento bastam serviço + barbeiro +
horário (`booking_ready`). WhatsApp próprio e pagamento online são **opcionais** e
não bloqueiam.

- `GET /api/tenant/readiness` → `{ checks, bookingReady, completed }`
- Alimenta a tela **Primeiros passos** (`/admin/primeiros-passos`), que marca cada
  passo como concluído/pendente conforme o backend e mostra o banner de "já pode
  receber agendamentos" quando `bookingReady`.

## Disponibilidade (backend é a fonte da verdade)

`App\Support\Tenant\AvailabilityService` calcula os horários livres respeitando, em
conjunto: horário da barbearia (`tenants.horarios`) ∩ escala do barbeiro
(`dias_trabalho`/`inicio_min`/`fim_min`), passo de `slot_minutes`, agendamentos
existentes (exceto `noshow`/`cancelado`), exceções de agenda e antecedência mínima.

- `GET /api/agendamentos/disponibilidade?barbeiroId=&data=&duracaoMin=` → `{ slots: [{ inicioMin, hora }] }`
- O frontend apenas **exibe** os slots; a criação em `store()` **revalida tudo** de novo.

### Concorrência

`AgendamentoController::store()` faz a checagem de conflito e a criação **na mesma
transação**, travando a linha do barbeiro (`lockForUpdate`). Duas reservas
concorrentes do mesmo horário serializam: a segunda revalida já vendo a primeira e
é rejeitada — sem dupla marcação.

## Exceções de agenda (`schedule_exceptions`)

Folga/férias/feriado/bloqueio/ausência sem alterar a escala semanal.
`barbeiro_id` null = vale para a barbearia inteira; preenchido = só aquele
profissional. Dia inteiro ou faixa de horário.

- `GET/POST /api/schedule-exceptions`, `DELETE /api/schedule-exceptions/{id}`
- Entram tanto no cálculo de disponibilidade quanto na validação de `store()`/remarcação.

## Regras de agendamento (colunas dedicadas, sem JSON gigante)

Em `tenants`: `min_advance_minutes`, `max_advance_days`, `slot_minutes`,
`allow_cancellation`, `cancellation_limit_hours`, `allow_reschedule`,
`allow_no_preference`, `require_verified_phone`.

- `GET/PATCH /api/configuracoes/agendamento` (`TenantSettingsController`).
- `min_advance_minutes`/`max_advance_days` são aplicados em `store()`
  (`assertDentroDaAntecedencia`); `require_verified_phone` exige OTP no telefone do
  cliente quando o agendamento parte dele (`assertTelefoneVerificado`).

## Pagamento online

- `GET/PATCH /api/configuracoes/pagamento`.
- **Só é possível ligar** `online_payment_enabled` com uma `PaymentAccount` ativa —
  o backend recusa (422) caso contrário. O frontend nunca liga sozinho; segredos
  (access_token) nunca aparecem no payload.

## WhatsApp

- `GET/PATCH /api/configuracoes/whatsapp` — leitura traz modo, disponibilidade da
  feature, status da conta (sem token), uso do mês e falhas recentes.
- Transição `platform → tenant` é **guardada**: exige a feature `custom_whatsapp`
  no plano **e** uma `WhatsAppAccount` ativa. Voltar para `platform` é sempre
  permitido.

## Papéis

Reaproveita os papéis existentes (spatie): `dono` (Owner), `gerente` (Admin),
`recepcao` (Receptionist), `barbeiro` (Barber). `platform_admin` é um `user_type`
à parte — nunca atribuível aqui. Limites `max_users`/`max_barbers` do plano
continuam sendo aplicados pelo `UsageLimitManager`.

## Auditoria de mudanças sensíveis (`tenant_audit_logs`)

`App\Support\Tenant\TenantAudit::log()` registra, escopado ao tenant e sem
segredos: `appointment_settings_changed`, `payment_settings_changed`,
`whatsapp_mode_changed`, `schedule_changed` (horário da barbearia e exceções),
`user_role_changed`, `barber_disabled`. Separado de `platform_audit_logs`
(domínios distintos).

## Fora de escopo (por ora)

Cartão/boleto/split/impostos, múltiplas unidades, domínio personalizado, Embedded
Signup do WhatsApp, impersonação de tenant, onboarding via Google, cupons e
indicação.
