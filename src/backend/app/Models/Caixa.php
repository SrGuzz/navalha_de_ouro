<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Caixa extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'caixas';

    protected $fillable = [
        'id', 'tenant_id', 'aberto_por_nome', 'valor_inicial', 'status', 'aberto_em',
        'fechado_em', 'fechado_por_nome', 'valor_informado', 'valor_esperado', 'diferenca', 'observacao',
    ];

    protected $casts = [
        'valor_inicial' => 'float',
        'valor_informado' => 'float',
        'valor_esperado' => 'float',
        'diferenca' => 'float',
        'aberto_em' => 'datetime',
        'fechado_em' => 'datetime',
    ];

    public function movimentos(): HasMany
    {
        return $this->hasMany(MovimentoCaixa::class);
    }

    public function pagamentos(): HasMany
    {
        return $this->hasMany(ComandaPagamento::class);
    }
}
