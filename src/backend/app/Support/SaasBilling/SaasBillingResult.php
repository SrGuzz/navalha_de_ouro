<?php

namespace App\Support\SaasBilling;

/**
 * Resultado genérico de uma operação de billing SaaS no provider. `id` é o
 * identificador criado (customer/subscription/payment), `status` o status cru e
 * `data` traz campos extras (ex.: nextDueDate, value). Nunca carrega segredos.
 */
class SaasBillingResult
{
    /**
     * @param  array<string, mixed>  $data
     */
    public function __construct(
        public readonly bool $success,
        public readonly ?string $id = null,
        public readonly ?string $status = null,
        public readonly array $data = [],
        public readonly ?string $errorCode = null,
        public readonly ?string $errorMessage = null,
    ) {}

    /**
     * @param  array<string, mixed>  $data
     */
    public static function ok(?string $id = null, ?string $status = null, array $data = []): self
    {
        return new self(true, $id, $status, $data);
    }

    public static function fail(string $errorCode, ?string $errorMessage = null): self
    {
        return new self(false, errorCode: $errorCode, errorMessage: $errorMessage);
    }
}
