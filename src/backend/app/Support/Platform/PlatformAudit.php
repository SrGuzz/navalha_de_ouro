<?php

namespace App\Support\Platform;

use App\Models\PlatformAuditLog;

/** Auditoria de operações administrativas da plataforma. Nunca registra segredos. */
class PlatformAudit
{
    /**
     * @param  array<string, mixed>  $metadata
     */
    public static function log(
        ?string $actorUserId,
        string $action,
        ?string $targetType = null,
        ?string $targetId = null,
        array $metadata = [],
    ): void {
        PlatformAuditLog::create([
            'actor_user_id' => $actorUserId,
            'action' => $action,
            'target_type' => $targetType,
            'target_id' => $targetId,
            'metadata' => $metadata ?: null,
            'created_at' => now(),
        ]);
    }
}
