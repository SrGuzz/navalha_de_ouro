<?php

namespace App\Support\Tenant;

use App\Models\Tenant;

/**
 * Resultado da resolução de um Host para tenant. Sem tenant, carrega o status
 * HTTP e a mensagem que a borda deve devolver (404 não identificado/inexistente,
 * 403 indisponível) — nunca um fallback para outra barbearia.
 */
final class TenantResolution
{
    private function __construct(
        public readonly ?Tenant $tenant,
        public readonly int $status,
        public readonly string $message,
    ) {}

    public static function found(Tenant $tenant): self
    {
        return new self($tenant, 200, '');
    }

    public static function failed(int $status, string $message): self
    {
        return new self(null, $status, $message);
    }

    public function ok(): bool
    {
        return $this->tenant !== null;
    }
}
