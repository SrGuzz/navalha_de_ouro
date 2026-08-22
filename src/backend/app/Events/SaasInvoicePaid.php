<?php

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;

/** Fatura SaaS paga. Carrega o tenant, a assinatura e a fatura. */
class SaasInvoicePaid
{
    use Dispatchable;

    public function __construct(
        public string $tenantId,
        public string $subscriptionId,
        public string $invoiceId,
    ) {}
}
