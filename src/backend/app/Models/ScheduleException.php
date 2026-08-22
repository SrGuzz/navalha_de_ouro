<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Exceção pontual de agenda (folga/férias/feriado/bloqueio/ausência). */
class ScheduleException extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'schedule_exceptions';

    protected $fillable = [
        'id', 'tenant_id', 'barbeiro_id', 'data', 'dia_inteiro', 'inicio_min', 'fim_min', 'tipo', 'motivo',
    ];

    protected $casts = [
        'data' => 'date:Y-m-d',
        'dia_inteiro' => 'boolean',
        'inicio_min' => 'integer',
        'fim_min' => 'integer',
    ];

    public function barbeiro(): BelongsTo
    {
        return $this->belongsTo(Barbeiro::class);
    }

    /** A exceção cobre o intervalo [inicio, fim) do agendamento nesse dia? */
    public function cobre(int $inicioMin, int $fimMin): bool
    {
        if ($this->dia_inteiro || $this->inicio_min === null || $this->fim_min === null) {
            return true;
        }

        return $inicioMin < $this->fim_min && $this->inicio_min < $fimMin;
    }
}
