<?php

namespace App\Enums;

use Illuminate\Support\Carbon;

/** Periodicidade de cobrança de um plano SaaS. Preparado para anual sem refação. */
enum BillingInterval: string
{
    case Monthly = 'monthly';
    case Yearly = 'yearly';

    /** Ciclo correspondente na API do Asaas. */
    public function asaasCycle(): string
    {
        return match ($this) {
            self::Monthly => 'MONTHLY',
            self::Yearly => 'YEARLY',
        };
    }

    /** Avança uma data em um período deste intervalo. */
    public function advance(Carbon $from): Carbon
    {
        return match ($this) {
            self::Monthly => $from->copy()->addMonthNoOverflow(),
            self::Yearly => $from->copy()->addYearNoOverflow(),
        };
    }

    /**
     * Próximo vencimento preservando o DIA DE ANIVERSÁRIO do contrato: um
     * contrato do dia 31 vence em 28/29 de fevereiro e volta ao dia 31 em março
     * (o mês curto não desloca a referência para sempre). Sem âncora, usa o dia
     * da própria data.
     */
    public function nextAnchored(Carbon $from, ?int $anchorDay = null): Carbon
    {
        $dia = $anchorDay ?: $from->day;
        $alvo = match ($this) {
            self::Monthly => $from->copy()->startOfMonth()->addMonthNoOverflow(),
            self::Yearly => $from->copy()->startOfMonth()->addYearNoOverflow(),
        };

        return $alvo->day(min($dia, $alvo->daysInMonth))->setTimeFrom($from);
    }
}
