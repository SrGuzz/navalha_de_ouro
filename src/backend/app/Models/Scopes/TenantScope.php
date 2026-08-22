<?php

namespace App\Models\Scopes;

use App\Support\CurrentTenant;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Scope;

/**
 * Filtra automaticamente por tenant_id = tenant atual.
 *
 * Só aplica o filtro quando HÁ tenant no contexto. Sem contexto (Console/Seed/
 * Job sem tenant) não filtra — mas nessas execuções não há requisição de outro
 * tenant para vazar. Em HTTP o ResolveTenant garante que o contexto sempre
 * exista, então toda consulta normal fica isolada.
 */
class TenantScope implements Scope
{
    public function apply(Builder $builder, Model $model): void
    {
        $current = app(CurrentTenant::class);

        if ($current->check()) {
            $builder->where($model->getTable().'.tenant_id', $current->id());
        }
    }
}
