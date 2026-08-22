<?php

namespace App\Enums;

/**
 * Ciclo de vida de um lembrete (appointment_reminders), separado do log de
 * mensagens (whatsapp_messages). Só é "enviado" após o provider aceitar.
 */
enum ReminderStatus: string
{
    case Scheduled = 'scheduled';   // criado, aguardando disparo
    case Dispatched = 'dispatched'; // reivindicado pelo Scheduler e enfileirado
    case Processing = 'processing'; // Worker executando
    case Sent = 'sent';             // provider aceitou a requisição
    case Retryable = 'retryable';   // falha transitória; a fila vai retentar
    case Failed = 'failed';         // falha definitiva (sem retry automático)
    case Cancelled = 'cancelled';   // invalidado (ex.: agendamento remarcado) — não envia

    /** Estados ainda “canceláveis com segurança” (o envio ainda não aconteceu). */
    public function podeSerCancelado(): bool
    {
        return in_array($this, [self::Scheduled, self::Dispatched, self::Retryable, self::Processing], true);
    }
}
