<?php

namespace App\Listeners;

use App\Enums\WhatsAppTemplate;
use App\Events\AppointmentConfirmed;
use App\Jobs\SendAppointmentWhatsApp;

class SendAppointmentConfirmationWhatsApp
{
    public function handle(AppointmentConfirmed $event): void
    {
        SendAppointmentWhatsApp::dispatch(
            $event->tenantId,
            $event->agendamentoId,
            WhatsAppTemplate::AppointmentConfirmation,
        );
    }
}
