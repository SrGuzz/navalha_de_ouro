<?php

namespace App\Support\WhatsApp;

use App\Models\Agendamento;
use App\Models\Tenant;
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

    /** Opções de antecedência que a barbearia pode escolher (minutos). */
    public const ANTECEDENCIAS_MIN = [30, 60, 120, 180, 360, 720, 1440, 2880];

    /**
     * Antecedência do lembrete desta barbearia, em minutos: a escolhida em
     * Configurações › Regras de agendamento ou o padrão do ambiente.
     */
    public static function antecedenciaMin(Tenant $tenant): int
    {
        return (int) ($tenant->lembrete_antecedencia_min ?: (int) config('whatsapp.reminder.lead_hours', 24) * 60);
    }

    /**
     * Instante-alvo de envio (UTC) para um lembrete com `leadMin` minutos de
     * antecedência. Determinístico: mesma entrada → mesmo valor (base da
     * idempotência e da revalidação).
     */
    public static function scheduledFor(Agendamento $agendamento, int $leadMin, string $tz): Carbon
    {
        return self::start($agendamento, $tz)->subMinutes($leadMin)->utc();
    }
}
