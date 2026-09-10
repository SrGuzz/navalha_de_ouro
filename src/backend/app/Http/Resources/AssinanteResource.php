<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin \App\Models\Assinatura */
class AssinanteResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'clienteId' => $this->cliente_id,
            'clienteNome' => $this->cliente_nome,
            'planoId' => $this->plano_id,
            'planoNome' => $this->plano_nome,
            'contractedPrice' => $this->contracted_price !== null ? (float) $this->contracted_price : null,
            'billingCycle' => $this->billing_cycle,
            'status' => $this->status,
            'usoCicloLabel' => $this->uso_ciclo_label,
            'proximaCobranca' => $this->proxima_cobranca,
            'nextDueDate' => optional($this->next_due_date)->format('Y-m-d'),
            'paymentMethod' => $this->card ? [
                'id' => $this->card->id,
                'brand' => $this->card->brand ?: 'Cartão',
                'lastFour' => $this->card->last_four,
            ] : null,
        ];
    }
}
