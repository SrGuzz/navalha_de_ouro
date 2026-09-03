# Templates de WhatsApp (Meta Cloud API)

Todos os nomes de template vivem em **um único lugar**: o enum
[`App\Enums\WhatsAppTemplate`](../app/Enums/WhatsAppTemplate.php). Nenhuma string
de template deve aparecer solta no código. O idioma é configurável em
`config/whatsapp.php` (`language`, via `WHATSAPP_TEMPLATE_LANGUAGE`, default
`pt_BR`). Os parâmetros são montados por uma camada central
([`WhatsAppManager`](../app/Support/WhatsApp/WhatsAppManager.php)) em ordem
**determinística** — a mesma ordem precisa ser configurada no corpo do template
aprovado na Meta.

> ⚠️ **Antes do deploy de produção:** os 4 templates abaixo precisam ser
> **criados e aprovados** no WhatsApp Manager da Meta (Business Manager), no
> mesmo idioma de `WHATSAPP_TEMPLATE_LANGUAGE`. Enquanto não aprovados, os envios
> retornam erro da Meta (registrado em `whatsapp_messages` com `status=failed`).

## Parâmetros por template (ordem determinística)

Os agendamentos usam o mesmo conjunto de 5 variáveis, montado em
`WhatsAppManager::parametros()`:

| Ordem | `{{1}}` | `{{2}}` | `{{3}}` | `{{4}}` | `{{5}}` |
|-------|---------|---------|---------|---------|---------|
| valor | nome da barbearia (tenant) | primeiro nome do cliente | nome do serviço | data (`d/m`) | hora (`HH:MM`) |

### `appointment_confirmation`
Enviado quando um agendamento com cliente é criado.

Cabeçalho:
`Agendamento confirmado ✅`

Corpo:

```text
Olá, {{2}}! Seu horário na *{{1}}* está confirmado.

✂️ *Serviço:* {{3}}
📅 *Data:* {{4}}
🕒 *Horário:* {{5}}

Se precisar remarcar ou cancelar, avise com antecedência. Até breve! 💈
```

### `appointment_reminder`
Enviado pelo Scheduler (`whatsapp:send-reminders`) dentro da janela de lembrete
(`WHATSAPP_REMINDER_LEAD_HOURS`, default 24h).

Cabeçalho:
`Lembrete do seu horário ⏰`

Corpo:

```text
Olá, {{2}}! Passando para lembrar do seu horário na *{{1}}*.

✂️ *Serviço:* {{3}}
📅 *Data:* {{4}}
🕒 *Horário:* {{5}}

Se não puder comparecer, avise com antecedência. Até logo! 💈
```

### `appointment_cancelled`
Enviado quando um agendamento com cliente é cancelado.

Cabeçalho:
`Agendamento cancelado ❌`

Corpo:

```text
Olá, {{2}}! Seu horário na *{{1}}* foi cancelado.

✂️ *Serviço:* {{3}}
📅 *Data:* {{4}}
🕒 *Horário:* {{5}}

Quando quiser, é só agendar um novo horário. Até breve! 💈
```

### `phone_verification`
Fluxo de OTP (conta **central** da plataforma). Um único parâmetro:

| Ordem | `{{1}}` |
|-------|---------|
| valor | código de verificação |

Corpo sugerido (categoria **Authentication** na Meta):
`Seu código de verificação é {{1}}.`

## Checklist de produção

- [ ] Criar os 4 templates na Meta com **exatamente** a ordem de parâmetros acima.
- [ ] Aprovar no idioma de `WHATSAPP_TEMPLATE_LANGUAGE`.
- [ ] Preencher as variáveis de ambiente (ver README/`.env.example`):
      `META_WHATSAPP_PHONE_NUMBER_ID`, `META_WHATSAPP_ACCESS_TOKEN`,
      `META_WHATSAPP_WABA_ID`, `META_WHATSAPP_BUSINESS_ID`,
      `META_WHATSAPP_VERIFY_TOKEN`, `META_APP_SECRET`.
- [ ] Configurar o webhook na Meta apontando para `POST /api/webhooks/whatsapp`
      com o mesmo `hub.verify_token` de `META_WHATSAPP_VERIFY_TOKEN`.
