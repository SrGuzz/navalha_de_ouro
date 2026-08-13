<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Database\Factories\ClienteFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Cliente extends Model
{
    /** @use HasFactory<ClienteFactory> */
    use HasFactory;

    use HasStringId;

    protected $fillable = [
        'id', 'barbearia_id', 'nome', 'telefone', 'email', 'cliente_desde',
        'visitas', 'faltas', 'observacoes', 'preferencias', 'plano_id',
        'fidelidade_selos', 'creditos',
    ];

    protected $casts = [
        'cliente_desde' => 'date:Y-m-d',
        'visitas' => 'integer',
        'faltas' => 'integer',
        'preferencias' => 'array',
        'fidelidade_selos' => 'integer',
        'creditos' => 'float',
    ];

    public function plano(): BelongsTo
    {
        return $this->belongsTo(Plano::class);
    }

    public function assinatura(): BelongsTo
    {
        return $this->belongsTo(Assinatura::class, 'id', 'cliente_id');
    }

    public function agendamentos(): HasMany
    {
        return $this->hasMany(Agendamento::class);
    }
}
