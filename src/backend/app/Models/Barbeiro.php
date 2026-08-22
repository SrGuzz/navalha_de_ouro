<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Barbeiro extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $fillable = [
        'id', 'tenant_id', 'nome', 'iniciais', 'cor', 'especialidades',
        'nota_media', 'avaliacoes', 'horario', 'ativo',
        'dias_trabalho', 'inicio_min', 'fim_min',
    ];

    protected $casts = [
        'nota_media' => 'float',
        'avaliacoes' => 'integer',
        'ativo' => 'boolean',
        'dias_trabalho' => 'array',
        'inicio_min' => 'integer',
        'fim_min' => 'integer',
    ];

    /** @return list<int> dias da semana trabalhados (0 = domingo) */
    public function diasTrabalho(): array
    {
        return array_values(array_map('intval', $this->dias_trabalho ?? []));
    }

    public function trabalhaEm(int $diaSemana): bool
    {
        return in_array($diaSemana, $this->diasTrabalho(), true);
    }

    public function agendamentos(): HasMany
    {
        return $this->hasMany(Agendamento::class);
    }
}
