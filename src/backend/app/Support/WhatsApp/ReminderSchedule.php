<?php

namespace App\Support\WhatsApp;

use App\Models\Agendamento;
use Illuminate\Support\Carbon;

/**
 * Cálculo ÚNICO de quando um lembrete deve disparar. Usado pelo Scheduler (ao
 * materializar), pelo Listener de reagendamento (ao reconstruir) e pelo Job (ao
 * revalidar antes do envio) — assim todos concordam sobre o mesmo instante.
 */
class ReminderSchedule
{
    /** Início do agendamento como instante absoluto, no fuso do tenant. */
    public static function start(Agendamento $agendamento, string $tz): Carbon
    {
        return Carbon::parse($agendamento->data->toDateString(), $tz)
            ->addMinutes((int) $agendamento->inicio_min);
    }

    /**
     * Instante-alvo de envio (UTC) para um lembrete com `lead` horas de
     * antecedência. Determinístico: mesma entrada → mesmo valor (base da
     * idempotência e da revalidação).
     */
    public static function scheduledFor(Agendamento $agendamento, int $lead, string $tz): Carbon
    {
        return self::start($agendamento, $tz)->subHours($lead)->utc();
    }
}
