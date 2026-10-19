<?php

namespace App\Http\Resources;

use App\Models\Agendamento;
use App\Support\Payments\RefundView;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Agendamento */
class AgendamentoResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return array_filter([
            'id' => $this->id,
            'clienteId' => $this->cliente_id ?? '',
            'clienteNome' => $this->cliente_nome ?? '',
            'servicoId' => $this->servico_id ?? '',
            'servicoNome' => $this->servico_nome,
            'servicosAdicionais' => $this->servicos_adicionais ? $this->adicionais() : null,
            'barbeiroId' => $this->barbeiro_id,
            'data' => optional($this->data)->format('Y-m-d'),
            'inicioMin' => $this->inicio_min,
            'duracaoMin' => $this->duracao_min,
            'status' => $this->status,
            'pago' => $this->pago,
            'assinante' => $this->assinante,
            'observacoes' => $this->observacoes,
            'formaPagamento' => $this->forma_pagamento,
        ], fn ($v) => $v !== null) + RefundView::forAppointment($this->resource);
    }
}
