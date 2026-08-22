<?php

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;

/** Evento de domínio do billing SaaS (extensível: e-mail, WhatsApp, analytics). */
class SaasSubscriptionPastDue
{
    use Dispatchable;

    public function __construct(
        public string $tenantId,
        public string $subscriptionId,
    ) {}
}
