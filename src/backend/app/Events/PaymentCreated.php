<?php

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;

/** Cobrança criada (pending). Carrega o tenant explicitamente. */
class PaymentCreated
{
    use Dispatchable;

    public function __construct(
        public string $tenantId,
        public string $paymentId,
    ) {}
}
