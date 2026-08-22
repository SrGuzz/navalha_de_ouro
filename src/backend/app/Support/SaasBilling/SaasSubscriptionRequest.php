<?php

namespace App\Support\SaasBilling;

/** Requisição de assinatura recorrente ao provider (agnóstico). */
class SaasSubscriptionRequest
{
    public function __construct(
        public readonly string $customerId,
        public readonly int $amountCents,
        public readonly string $cycle,        // ex.: MONTHLY (traduzido do BillingInterval)
        public readonly string $nextDueDate,  // Y-m-d
        public readonly string $billingType,  // PIX (inicial)
        public readonly string $description,
        public readonly string $externalReference,
    ) {}

    public function amount(): float
    {
        return round($this->amountCents / 100, 2);
    }
}
