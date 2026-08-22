<?php

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;

/** Agendamento cancelado. Carrega tenant_id (não há Request no worker). */
class AppointmentCancelled
{
    use Dispatchable;

    public function __construct(
        public string $tenantId,
        public string $agendamentoId,
    ) {}
}
