<?php

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;

/**
 * Tenant provisionado com sucesso (após commit). Ponto de extensão para
 * boas-vindas (e-mail/WhatsApp), analytics e CRM — desacoplado do provisionamento.
 */
class TenantProvisioned
{
    use Dispatchable;

    public function __construct(public string $tenantId) {}
}
