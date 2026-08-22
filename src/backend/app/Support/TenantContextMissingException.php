<?php

namespace App\Support;

use RuntimeException;

/**
 * Disparada quando uma operação tenant-scoped é tentada sem tenant no contexto.
 * A aplicação FALHA explicitamente em vez de assumir um tenant default.
 */
class TenantContextMissingException extends RuntimeException
{
    public function __construct(string $message = 'Nenhum tenant no contexto atual (CurrentTenant não definido).')
    {
        parent::__construct($message);
    }
}
