<?php

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;

/**
 * Cliente contratou um plano de assinatura (recorrência criada no provider e
 * gravada localmente). Disparado APÓS o commit — dispara o e-mail de boas-vindas.
 * Não é disparado no retry idempotente (mesmo plano já ativo).
 */
class MembershipStarted
{
    use Dispatchable;

    public function __construct(
        public string $tenantId,
        public string $assinaturaId,
    ) {}
}
