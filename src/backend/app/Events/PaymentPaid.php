<?php

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;

/**
 * Pagamento confirmado pelo provider (via webhook). Dispara a confirmação do
 * agendamento e as notificações — Payment e WhatsApp seguem desacoplados.
 */
class PaymentPaid
{
    use Dispatchable;

    public function __construct(
        public string $tenantId,
        public string $paymentId,
    ) {}
}
