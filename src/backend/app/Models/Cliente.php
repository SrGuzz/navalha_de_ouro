<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Database\Factories\ClienteFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Laravel\Sanctum\HasApiTokens;

class Cliente extends Authenticatable
{
    /** @use HasFactory<ClienteFactory> */
    use HasFactory;

    // Permite ao cliente emitir tokens Sanctum e autenticar na área do cliente.
    use HasApiTokens;

    use HasStringId;

    protected $fillable = [
        'id', 'barbearia_id', 'nome', 'telefone', 'email', 'password', 'cliente_desde',
        'visitas', 'faltas', 'observacoes', 'preferencias', 'plano_id',
        'fidelidade_selos', 'creditos',
    ];

    protected $hidden = ['password'];

    protected $casts = [
        'cliente_desde' => 'date:Y-m-d',
        'visitas' => 'integer',
        'faltas' => 'integer',
        'preferencias' => 'array',
        'fidelidade_selos' => 'integer',
        'creditos' => 'float',
        // Hasheia automaticamente ao atribuir; Hash::check na verificação.
        'password' => 'hashed',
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
