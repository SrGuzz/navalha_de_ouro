<?php

namespace App\Support\SaasBilling;

use App\Models\SaasBillingAuditLog;

/**
 * Trilha de auditoria do billing. Registra eventos relevantes com tenant,
 * subscription, ator (quando aplicável) e metadados — NUNCA credenciais.
 */
class SaasAudit
{
    /**
     * @param  array<string, mixed>  $meta
     */
    public static function log(
        string $event,
        string $tenantId,
        ?string $subscriptionId = null,
        array $meta = [],
        string $actorType = 'system',
        ?string $actorId = null,
    ): void {
        SaasBillingAuditLog::create([
            'tenant_id' => $tenantId,
            'saas_subscription_id' => $subscriptionId,
            'event' => $event,
            'actor_type' => $actorType,
            'actor_id' => $actorId,
            'meta' => $meta ?: null,
            'created_at' => now(),
        ]);
    }
}
