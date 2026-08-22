<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

class Produto extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $fillable = [
        'id', 'tenant_id', 'nome', 'categoria', 'quantidade', 'minimo', 'custo', 'venda',
    ];

    protected $casts = [
        'quantidade' => 'integer',
        'minimo' => 'integer',
        'custo' => 'float',
        'venda' => 'float',
    ];
}
