<?php

namespace App\Enums;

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
    public function advance(\Illuminate\Support\Carbon $from): \Illuminate\Support\Carbon
    {
        return match ($this) {
            self::Monthly => $from->copy()->addMonthNoOverflow(),
            self::Yearly => $from->copy()->addYearNoOverflow(),
        };
    }
}
