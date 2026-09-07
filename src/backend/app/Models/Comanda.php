<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Database\Factories\ComandaFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Comanda extends Model
{
    /** @use HasFactory<ComandaFactory> */
    use HasFactory;

    use BelongsToTenant;
    use HasStringId;

    protected $fillable = [
        'id', 'tenant_id', 'numero', 'cliente_id', 'cliente_nome',
        'barbeiro_id', 'barbeiro_nome', 'agendamento_id', 'status', 'fechada_em', 'assinante',
    ];

    protected $casts = [
        'assinante' => 'boolean',
        'fechada_em' => 'datetime',
    ];

    public function itens(): HasMany
    {
        return $this->hasMany(ComandaItem::class);
    }

    public function pagamentos(): HasMany
    {
        return $this->hasMany(ComandaPagamento::class);
    }
}
