<?php

namespace App\Support\Tenant;

use App\Models\TenantAuditLog;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Support\Facades\Auth;

/**
 * Auditoria de mudanças sensíveis do tenant. O tenant_id vem do contexto atual
 * (BelongsToTenant preenche); o ator é o usuário autenticado, quando houver.
 * NUNCA passe segredos no metadata.
 */
class TenantAudit
{
    /**
     * @param  array<string, mixed>  $metadata
     */
    public static function log(
        string $action,
        ?string $targetType = null,
        ?string $targetId = null,
        array $metadata = [],
    ): void {
        // Sem tenant no contexto não há o que auditar (rota de plataforma, etc.).
        if (! app(CurrentTenant::class)->get()) {
            return;
        }

        TenantAuditLog::create([
            'actor_user_id' => self::actorId(),
            'action' => $action,
            'target_type' => $targetType,
            'target_id' => $targetId,
            'metadata' => $metadata ?: null,
            'created_at' => now(),
        ]);
    }

    private static function actorId(): ?string
    {
        $user = Auth::guard('sanctum')->user();

        return $user instanceof User ? $user->id : null;
    }
}
