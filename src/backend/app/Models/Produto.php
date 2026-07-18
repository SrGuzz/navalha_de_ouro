<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

class Produto extends Model
{
    use HasStringId;

    protected $fillable = [
        'id', 'barbearia_id', 'nome', 'categoria', 'quantidade', 'minimo', 'custo', 'venda',
    ];

    protected $casts = [
        'quantidade' => 'integer',
        'minimo' => 'integer',
        'custo' => 'float',
        'venda' => 'float',
    ];
}
