<?php

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;

/**
 * Disparado quando a data/hora de um agendamento muda. Carrega o tenant
 * explicitamente (o Listener restabelece o contexto). O identificador do
 * agendamento é resolvido sob o tenant, nunca de forma global.
 */
class AppointmentRescheduled
{
    use Dispatchable;

    public function __construct(
        public string $tenantId,
        public string $agendamentoId,
    ) {}
}
