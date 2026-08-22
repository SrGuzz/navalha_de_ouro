<?php

namespace App\Enums;

/**
 * Tipo lógico do lembrete. Cada tipo mapeia para um template aprovado na Meta.
 * Hoje o Scheduler materializa apenas `reminder_24h`; os demais existem para
 * evolução (confirmação imediata continua no fluxo por evento).
 */
enum ReminderType: string
{
    case Confirmation = 'confirmation';
    case Reminder24h = 'reminder_24h';
    case Reminder2h = 'reminder_2h';

    public function template(): WhatsAppTemplate
    {
        return match ($this) {
            self::Confirmation => WhatsAppTemplate::AppointmentConfirmation,
            self::Reminder24h, self::Reminder2h => WhatsAppTemplate::AppointmentReminder,
        };
    }
}
