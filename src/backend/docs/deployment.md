# Requisitos operacionais de produção

> **Fase J — homologação integrada:** para o quadro completo (arquitetura, DNS,
> SSL, Nginx, envs, isolamento, health, observabilidade, backup, deploy/rollback)
> veja [homologacao.md](homologacao.md), [production-runbook.md](production-runbook.md)
> e [go-live-checklist.md](go-live-checklist.md). Este arquivo é o resumo de
> worker/scheduler/Meta.

Além das variáveis de ambiente (`.env.example`), a operação em produção depende
dos processos abaixo. Sem eles, notificações e lembretes de WhatsApp **não são
entregues**.

## 1. Worker de fila (obrigatório)

Confirmações, cancelamentos, lembretes e o OTP são enfileirados
(`QUEUE_CONNECTION=database`). É preciso um worker rodando continuamente:

```bash
php artisan queue:work --queue=default --tries=3 --max-time=3600
```

Recomendado supervisioná-lo (Supervisor/systemd) para reiniciar ao cair. Sem o
worker, os Jobs ficam parados na tabela `jobs` e nada é enviado.

Falhas terminais vão para `failed_jobs` (`php artisan queue:failed` para listar).

## 2. Scheduler / cron (obrigatório)

O disparo de lembretes é agendado pelo scheduler do Laravel
(`whatsapp:send-reminders`, a cada 15 min). Em produção, registre **uma** entrada
de cron que roda o scheduler a cada minuto:

```bash
* * * * * cd /caminho/do/app && php artisan schedule:run >> /dev/null 2>&1
```

O comando é idempotente e usa `withoutOverlapping`; rodar de novo não duplica
lembrete (ver `appointment_reminders`).

## 3. Webhook da Meta

- Configure o webhook apontando para `POST /api/webhooks/whatsapp`.
- `hub.verify_token` deve ser igual a `META_WHATSAPP_VERIFY_TOKEN` (handshake GET).
- **`META_APP_SECRET` é obrigatório**: valida a assinatura `X-Hub-Signature-256`
  de todo POST. Sem ele, o webhook rejeita tudo (fail-closed).
  - *Melhoria futura (não bloqueante):* suportar **dois segredos** simultâneos
    para permitir rotação do App Secret sem janela de indisponibilidade. Hoje a
    validação usa um único segredo — a rotação exige atualizar a variável e
    aceitar uma breve janela.

## 4. Templates da Meta (antes do envio real)

Os 4 templates precisam estar **criados e aprovados** na Meta antes de enviar em
produção (ver [whatsapp-templates.md](whatsapp-templates.md)):
`appointment_confirmation`, `appointment_reminder`, `appointment_cancelled`,
`phone_verification`. Enquanto não aprovados, os envios são registrados em
`whatsapp_messages` com `status=failed` (não quebram a aplicação).

## 5. Credenciais de WhatsApp

Em produção, usar qualquer funcionalidade de WhatsApp sem as credenciais
obrigatórias falha explicitamente (`WhatsAppNotConfiguredException`) — não há
fallback silencioso. Preencha, no mínimo:
`META_WHATSAPP_PHONE_NUMBER_ID`, `META_WHATSAPP_ACCESS_TOKEN`,
`META_WHATSAPP_WABA_ID`, `META_WHATSAPP_BUSINESS_ID`,
`META_WHATSAPP_VERIFY_TOKEN`, `META_APP_SECRET`.
