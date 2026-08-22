<?php

namespace App\Support\Payments;

/** Dados do pagador enviados ao provider (para criar/associar o customer). */
class PaymentCustomer
{
    public function __construct(
        public readonly string $name,
        public readonly ?string $email = null,
        public readonly ?string $phone = null,
        public readonly ?string $cpfCnpj = null,
        public readonly ?string $externalReference = null,
    ) {}
}
