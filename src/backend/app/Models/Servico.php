<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

class Servico extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $fillable = [
        'id', 'tenant_id', 'nome', 'duracao_min', 'preco', 'comissao_pct',
        'tipo', 'ativo', 'cobre_por_assinatura',
    ];

    protected $casts = [
        'duracao_min' => 'integer',
        'preco' => 'float',
        'comissao_pct' => 'integer',
        'ativo' => 'boolean',
        'cobre_por_assinatura' => 'boolean',
    ];
}
