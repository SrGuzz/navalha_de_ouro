<?php

namespace App\Listeners;

use App\Enums\WhatsAppTemplate;
use App\Events\AppointmentCancelled;
use App\Jobs\SendAppointmentWhatsApp;

class SendAppointmentCancellationWhatsApp
{
    public function handle(AppointmentCancelled $event): void
    {
        SendAppointmentWhatsApp::dispatch(
            $event->tenantId,
            $event->agendamentoId,
            WhatsAppTemplate::AppointmentCancelled,
        );
    }
}
