<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/**
 * Código de uso único e vínculo da ficha local (filial) com a assinatura da
 * origem. Fica entre dois tenants, por isso não tem TenantScope: toda consulta
 * filtra `origem_tenant_id` ou `tenant_id` (a unidade) explicitamente.
 *
 * Pendente = código gerado, sem cliente; ativo = vinculado e não revogado.
 * O código só existe como hash (`codigo_hash`), nunca em texto claro.
 */
class AssinaturaVinculo extends Model
{
    use HasStringId;

    protected $table = 'assinatura_vinculos';

    protected $fillable = [
        'id', 'assinatura_id', 'origem_tenant_id', 'tenant_id', 'cliente_id',
        'codigo_hash', 'codigo_expira_em', 'vinculado_em', 'revogado_em', 'revogado_motivo',
    ];

    protected $hidden = ['codigo_hash'];

    protected $casts = [
        'codigo_expira_em' => 'datetime',
        'vinculado_em' => 'datetime',
        'revogado_em' => 'datetime',
    ];

    public function ativo(): bool
    {
        return $this->vinculado_em !== null && $this->revogado_em === null;
    }

    public function scopeAtivos($query)
    {
        return $query->whereNotNull('vinculado_em')->whereNull('revogado_em');
    }

    public function scopePendentes($query)
    {
        return $query->whereNull('vinculado_em')->whereNull('revogado_em')->whereNotNull('codigo_hash');
    }
}
