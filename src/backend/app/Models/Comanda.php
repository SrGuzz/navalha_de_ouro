<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Comanda extends Model
{
    use HasStringId;

    protected $fillable = [
        'id', 'barbearia_id', 'numero', 'cliente_id', 'cliente_nome',
        'barbeiro_id', 'barbeiro_nome', 'status', 'assinante',
    ];

    protected $casts = [
        'assinante' => 'boolean',
    ];

    public function itens(): HasMany
    {
        return $this->hasMany(ComandaItem::class);
    }
}
