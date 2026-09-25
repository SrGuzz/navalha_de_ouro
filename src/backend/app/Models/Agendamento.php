<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Database\Factories\AgendamentoFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Agendamento extends Model
{
    use BelongsToTenant;

    /** @use HasFactory<AgendamentoFactory> */
    use HasFactory;
    use HasStringId;

    protected $fillable = [
        'id', 'tenant_id', 'cliente_id', 'cliente_nome', 'servico_id', 'servico_nome',
        'barbeiro_id', 'data', 'inicio_min', 'duracao_min', 'status', 'pago',
        'assinante', 'observacoes', 'forma_pagamento',
    ];

    protected $casts = [
        'data' => 'date:Y-m-d',
        'inicio_min' => 'integer',
        'duracao_min' => 'integer',
        'pago' => 'boolean',
        'assinante' => 'boolean',
    ];

    public function cliente(): BelongsTo
    {
        return $this->belongsTo(Cliente::class);
    }

    public function barbeiro(): BelongsTo
    {
        return $this->belongsTo(Barbeiro::class);
    }

    public function servico(): BelongsTo
    {
        // Histórico: o agendamento continua enxergando um serviço já excluído.
        return $this->belongsTo(Servico::class)->withTrashed();
    }
}
