<?php

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;

/** Plano da assinatura alterado (upgrade/downgrade). */
class SaasPlanChanged
{
    use Dispatchable;

    public function __construct(
        public string $tenantId,
        public string $subscriptionId,
        public ?string $fromPlanId,
        public string $toPlanId,
    ) {}
}
