<?php

namespace App\Support\Payments;

use App\Enums\PaymentMethod;

/**
 * Requisição de cobrança, agnóstica de provider. `amountCents` é inteiro (nunca
 * float); o provider formata como precisar. `externalReference` é o id do nosso
 * Payment — permite casar o webhook de volta.
 */
class PaymentRequest
{
    public function __construct(
        public readonly PaymentMethod $method,
        public readonly int $amountCents,
        public readonly string $description,
        public readonly string $dueDate,          // Y-m-d
        public readonly PaymentCustomer $customer,
        public readonly string $externalReference,
        // Customer já resolvido no provider (reutilizado do CustomerPaymentProfile).
        public readonly ?string $providerCustomerId = null,
    ) {}

    /** Valor em unidade monetária (ex.: 30.00) para APIs que esperam número. */
    public function amount(): float
    {
        return round($this->amountCents / 100, 2);
    }
}
