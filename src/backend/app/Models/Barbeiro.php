<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Barbeiro extends Model
{
    use HasStringId;

    protected $fillable = [
        'id', 'barbearia_id', 'nome', 'iniciais', 'cor', 'especialidades',
        'nota_media', 'avaliacoes', 'horario', 'ativo',
    ];

    protected $casts = [
        'nota_media' => 'float',
        'avaliacoes' => 'integer',
        'ativo' => 'boolean',
    ];

    public function agendamentos(): HasMany
    {
        return $this->hasMany(Agendamento::class);
    }
}
