<?php

namespace App\Support\SaasBilling;

/** Dados do tenant enviados ao provider para criar o customer da plataforma. */
class SaasBillingCustomer
{
    public function __construct(
        public readonly string $name,
        public readonly ?string $email = null,
        public readonly ?string $cpfCnpj = null,
        public readonly ?string $phone = null,
        public readonly ?string $externalReference = null,
        public readonly ?string $postalCode = null,
        public readonly ?string $addressNumber = null,
    ) {}
}
