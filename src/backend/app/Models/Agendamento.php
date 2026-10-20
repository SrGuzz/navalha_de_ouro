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
        'assinante', 'observacoes', 'forma_pagamento', 'servicos_adicionais',
        // Uso do plano: assinatura que deu o benefício e, na filial, o serviço da origem consumido.
        'assinatura_id', 'servico_origem_id', 'benefit_version_id', 'benefit_group_id',
    ];

    protected $casts = [
        'data' => 'date:Y-m-d',
        'inicio_min' => 'integer',
        'duracao_min' => 'integer',
        'pago' => 'boolean',
        'assinante' => 'boolean',
        'servicos_adicionais' => 'array',
        'cancelado_em' => 'datetime',
    ];

    /**
     * Guarda quando e de qual status o horário foi cancelado (relatório de
     * faltas e cancelamentos). Reabrir o horário limpa os dois campos.
     */
    protected static function booted(): void
    {
        static::saving(function (Agendamento $agendamento) {
            if (! $agendamento->isDirty('status')) {
                return;
            }
            if ($agendamento->status === 'cancelado') {
                $agendamento->cancelado_em ??= now();
                $agendamento->cancelado_de ??= $agendamento->getOriginal('status');
            } elseif ($agendamento->getOriginal('status') === 'cancelado') {
                $agendamento->cancelado_em = null;
                $agendamento->cancelado_de = null;
            }
        });
    }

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

    /**
     * Serviços adicionais do mesmo horário (snapshot da reserva).
     *
     * @return list<array{servicoId: string, nome: string, duracaoMin: int, preco: float}>
     */
    public function adicionais(): array
    {
        return array_values($this->servicos_adicionais ?? []);
    }

    /**
     * Horário pelo plano: o que fica fora dele (extras que o plano não cobriu),
     * em centavos — é o que pode ser pago online. null quando não é pelo plano.
     */
    public function diferencaDoPlanoCents(): ?int
    {
        if (! $this->assinante || $this->forma_pagamento !== 'plano') {
            return null;
        }
        $fora = array_filter($this->adicionais(), fn ($s) => ($s['plano'] ?? false) !== true);

        return (int) round(array_sum(array_map(fn ($s) => (float) ($s['preco'] ?? 0), $fora)) * 100);
    }

    /** Valor dos serviços do horário: principal (preço atual) + adicionais (preço da reserva). */
    public function valorServicosCents(): int
    {
        $principal = $this->servico_id ? (float) (Servico::withTrashed()->find($this->servico_id)?->preco ?? 0) : 0.0;
        $extras = array_sum(array_map(fn ($s) => (float) ($s['preco'] ?? 0), $this->adicionais()));

        return (int) round(($principal + $extras) * 100);
    }
}
