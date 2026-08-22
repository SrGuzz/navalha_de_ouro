<?php

namespace App\Listeners;

use App\Events\TenantProvisioned;
use App\Support\Platform\PlatformAudit;

/**
 * Observabilidade do onboarding: registra a criação do tenant na auditoria da
 * plataforma. Ponto de extensão futuro (boas-vindas por WhatsApp/e-mail).
 */
class RecordTenantProvisioned
{
    public function handle(TenantProvisioned $event): void
    {
        PlatformAudit::log(null, 'tenant_provisioned', 'tenant', $event->tenantId, ['origem' => 'onboarding']);
    }
}
