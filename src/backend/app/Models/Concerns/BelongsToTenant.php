<?php

namespace App\Models\Concerns;

use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\TenantContextMissingException;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use RuntimeException;

/**
 * Isolamento multi-tenant central. Todo model que o usa:
 *  - é filtrado automaticamente por tenant_id = tenant atual (TenantScope);
 *  - recebe tenant_id automaticamente ao criar (do CurrentTenant);
 *  - em HTTP, NUNCA aceita um tenant_id vindo do cliente (é sempre sobrescrito
 *    pelo tenant do contexto — evita injeção cross-tenant no mass assignment);
 *  - sem tenant no contexto e sem tenant_id explícito → falha explícita;
 *  - proíbe alterar tenant_id de um registro existente.
 *
 * Bypass administrativo explícito: use o global scope do Eloquent —
 *   Model::withoutGlobalScope(TenantScope::class) — apenas em pontos conhecidos
 *   (Super Admin). A aplicação normal nunca roda sem isolamento.
 */
trait BelongsToTenant
{
    public static function bootBelongsToTenant(): void
    {
        static::addGlobalScope(new TenantScope);

        static::creating(function ($model) {
            $current = app(CurrentTenant::class);

            if ($current->check()) {
                // Contexto manda: ignora qualquer tenant_id vindo do cliente.
                $model->tenant_id = $current->id();
            } elseif (empty($model->tenant_id)) {
                // Sem contexto e sem tenant explícito (Seed/Job) → falha.
                throw new TenantContextMissingException(
                    'Criação tenant-scoped de '.$model::class.' sem tenant no contexto.'
                );
            }
            // Sem contexto, mas com tenant_id explícito (Seed/Command): mantém.
        });

        static::updating(function ($model) {
            if ($model->isDirty('tenant_id')) {
                throw new RuntimeException(
                    'tenant_id não pode ser alterado ('.$model::class.' #'.$model->getKey().').'
                );
            }
        });
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
