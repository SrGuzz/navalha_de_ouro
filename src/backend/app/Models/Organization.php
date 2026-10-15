<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Rede de barbearias (organização). Não é tenant e não tem TenantScope: só a
 * plataforma (e serviços que recebem a organização explicitamente) a consulta.
 * A matriz é uma das unidades da própria rede.
 */
class Organization extends Model
{
    use HasStringId;

    public const STATUS_ACTIVE = 'active';

    public const STATUS_DISABLED = 'disabled';

    protected $fillable = ['id', 'nome', 'slug', 'status', 'primary_tenant_id'];

    public function tenants(): HasMany
    {
        return $this->hasMany(Tenant::class);
    }

    public function matriz(): BelongsTo
    {
        return $this->belongsTo(Tenant::class, 'primary_tenant_id');
    }

    public function ativa(): bool
    {
        return $this->status === self::STATUS_ACTIVE;
    }
}
