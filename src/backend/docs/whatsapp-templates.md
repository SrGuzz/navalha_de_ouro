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

> **Uma mensagem por horário.** O cliente recebe só o lembrete (`appointment_reminder`),
> na antecedência que a barbearia escolhe, e o aviso de cancelamento
> (`appointment_cancelled`) quando quem cancela é a barbearia. A confirmação
> abaixo **não é mais enviada** (o template pode continuar aprovado na Meta, sem uso).

### `appointment_confirmation` (não é mais enviado)
Era enviado quando um agendamento com cliente era criado.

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
Enviado pelo Scheduler (`whatsapp:send-reminders`) na antecedência escolhida pela
barbearia em Configurações › Regras de agendamento (`tenants.lembrete_antecedencia_min`:
30 min, 1h, 2h, 3h, 6h, 12h, 1 dia ou 2 dias). Sem escolha, vale
`WHATSAPP_REMINDER_LEAD_HOURS` (padrão 24h). Horário cancelado, concluído ou com falta
não recebe; horário remarcado depois do envio recebe outro lembrete para o novo horário.

Categoria **Utilidade**. O texto não diz "amanhã": a janela é configurável e um
horário marcado em cima da hora também recebe o lembrete.

Cabeçalho:
`Seu horário está chegando ⏰`

Corpo:

```text
Olá, {{2}}! 👋

Seu horário na *{{1}}* está chegando. Confira:

✂️ *Serviço:* {{3}}
📅 *Data:* {{4}}
🕒 *Horário:* {{5}}

Chegue uns minutinhos antes para ser atendido sem correria. 😉

Precisa remarcar ou cancelar? Avise com antecedência para liberarmos o horário para outro cliente.

Te esperamos! 💈
```

Rodapé:
`Lembrete automático`

### `appointment_cancelled`
Enviado quando a **barbearia** cancela um agendamento com cliente (quem cancela pelo
site não recebe). Sai uma vez só por agendamento.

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

### `payment_instructions`
Enviado quando uma cobrança PIX é criada (ex.: agendamento pelo painel com
"Link de pagamento antecipado", ou o cliente escolhendo PIX). Tem um conjunto de
parâmetros **próprio** (não usa os 5 de agendamento), montado em
`WhatsAppManager::sendPaymentInstructions()`:

| Ordem | `{{1}}` | `{{2}}` | `{{3}}` | `{{4}}` | `{{5}}` |
|-------|---------|---------|---------|---------|---------|
| valor | nome da barbearia (tenant) | primeiro nome do cliente | valor (`R$ 0,00`) | nome do serviço | copia-e-cola do PIX |

Cabeçalho:
`Pagamento do seu horário 💳`

Corpo:

```text
Olá, {{2}}! Para garantir seu horário na *{{1}}*, é só pagar via PIX.

✂️ *Serviço:* {{4}}
💰 *Valor:* {{3}}

*PIX copia-e-cola:*
{{5}}

Copie o código acima e pague pelo app do seu banco. Assim que o pagamento cair,
seu horário é confirmado automaticamente. 💈
```

> O `{{5}}` é o copia-e-cola (payload EMV do PIX) — uma linha única, sem quebras.
> É ele que torna a mensagem pagável de qualquer banco, sem abrir o sistema.

## Checklist de produção

- [ ] Criar os 5 templates na Meta com **exatamente** a ordem de parâmetros acima.
- [ ] Aprovar no idioma de `WHATSAPP_TEMPLATE_LANGUAGE`.
- [ ] Preencher as variáveis de ambiente (ver README/`.env.example`):
      `META_WHATSAPP_PHONE_NUMBER_ID`, `META_WHATSAPP_ACCESS_TOKEN`,
      `META_WHATSAPP_WABA_ID`, `META_WHATSAPP_BUSINESS_ID`,
      `META_WHATSAPP_VERIFY_TOKEN`, `META_APP_SECRET`.
- [ ] Configurar o webhook na Meta apontando para `POST /api/webhooks/whatsapp`
      com o mesmo `hub.verify_token` de `META_WHATSAPP_VERIFY_TOKEN`.
