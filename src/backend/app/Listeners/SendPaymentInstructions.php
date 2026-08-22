<?php

namespace App\Listeners;

use App\Events\PaymentCreated;
use App\Jobs\SendPaymentInstructionsWhatsApp;

/** Cobrança criada → manda o cliente pagar (via fila, desacoplado do provider). */
class SendPaymentInstructions
{
    public function handle(PaymentCreated $event): void
    {
        SendPaymentInstructionsWhatsApp::dispatch($event->tenantId, $event->paymentId);
    }
}
