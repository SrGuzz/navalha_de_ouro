<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Plano extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'planos';

    protected $fillable = [
        'id', 'tenant_id', 'nome', 'preco_mensal', 'ciclo', 'beneficios_extras',
    ];

    protected $casts = [
        'preco_mensal' => 'float',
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
