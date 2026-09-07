<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin \App\Models\Comanda */
class ComandaResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'numero' => $this->numero,
            'clienteId' => $this->cliente_id,
            'clienteNome' => $this->cliente_nome,
            'barbeiroId' => $this->barbeiro_id,
            'barbeiroNome' => $this->barbeiro_nome,
            'agendamentoId' => $this->agendamento_id,
            'status' => $this->status,
            'assinante' => $this->assinante,
            'itens' => $this->itens->map(fn ($item) => array_filter([
                'id' => $item->id,
                'nome' => $item->nome,
                'tipo' => $item->tipo,
                'quantidade' => $item->quantidade,
                'servicoId' => $item->servico_id,
                'produtoId' => $item->produto_id,
                // `valor` é o preço UNITÁRIO; o total da linha é valor × quantidade.
                'valor' => $item->valor,
                'coberto' => $item->coberto,
                'observacao' => $item->observacao,
            ], fn ($v) => $v !== null))->values(),
        ];
    }
}
