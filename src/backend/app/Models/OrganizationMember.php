<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Acesso de uma pessoa ao relatório consolidado da rede, concedido pela AW
 * Code. Como Organization, não tem TenantScope: toda consulta filtra a rede
 * (e a matriz) explicitamente. Revogado = disabled_at preenchido.
 */
class OrganizationMember extends Model
{
    use HasStringId;

    public const PAPEL_CONSOLIDADO = 'consolidado';

    protected $table = 'organization_members';

    protected $fillable = ['id', 'organization_id', 'tenant_id', 'user_id', 'papel', 'concedido_em', 'disabled_at'];

    protected $casts = [
        'user_id' => 'integer',
        'concedido_em' => 'datetime',
        'disabled_at' => 'datetime',
    ];

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function ativo(): bool
    {
        return $this->disabled_at === null;
    }
}
