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
        public readonly string $billingType,  // PIX | BOLETO | CREDIT_CARD | UNDEFINED
        public readonly string $description,
        public readonly string $externalReference,
        // Cartão já tokenizado na conta da plataforma (só quando CREDIT_CARD).
        public readonly ?string $creditCardToken = null,
        public readonly ?string $remoteIp = null,
    ) {}

    public function amount(): float
    {
        return round($this->amountCents / 100, 2);
    }
}
