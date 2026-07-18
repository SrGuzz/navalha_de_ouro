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
            'status' => $this->status,
            'assinante' => $this->assinante,
            'itens' => $this->itens->map(fn ($item) => array_filter([
                'id' => $item->id,
                'nome' => $item->nome,
                'tipo' => $item->tipo,
                'valor' => $item->valor,
                'coberto' => $item->coberto,
                'observacao' => $item->observacao,
            ], fn ($v) => $v !== null))->values(),
        ];
    }
}
