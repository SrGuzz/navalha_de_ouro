<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * `ativo = false`: sai do site e não aceita novas assinaturas; os assinantes
 * atuais seguem normalmente. Exclusão é LÓGICA (SoftDeletes) e só é permitida
 * sem assinantes ativos — o registro fica no banco para o histórico.
 */
class Plano extends Model
{
    use BelongsToTenant;
    use HasStringId;
    use SoftDeletes;

    protected $table = 'planos';

    protected $fillable = [
        'id', 'tenant_id', 'nome', 'preco_mensal', 'ciclo', 'beneficios_extras', 'ativo', 'benefit_version_id',
    ];

    protected $casts = [
        'preco_mensal' => 'float',
        'ativo' => 'boolean',
    ];

    public function itens(): HasMany
    {
        return $this->hasMany(PlanoServico::class, 'plano_id');
    }

    public function assinaturas(): HasMany
    {
        return $this->hasMany(Assinatura::class, 'plano_id');
    }
}
