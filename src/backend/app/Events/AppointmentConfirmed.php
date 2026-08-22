<?php

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;

/** Agendamento confirmado. Carrega tenant_id (não há Request no worker). */
class AppointmentConfirmed
{
    use Dispatchable;

    public function __construct(
        public string $tenantId,
        public string $agendamentoId,
    ) {}
}
