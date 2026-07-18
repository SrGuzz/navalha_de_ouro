<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin \App\Models\Plano */
class PlanoResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'nome' => $this->nome,
            'precoMensal' => $this->preco_mensal,
            'ciclo' => $this->ciclo,
            'servicosIncluidos' => $this->itens->map(fn ($item) => [
                'servicoId' => $item->servico_id,
                'servicoNome' => $item->servico_nome,
                'quantidade' => $item->quantidade === null ? 'ilimitado' : $item->quantidade,
            ])->values(),
            'beneficiosExtras' => $this->beneficios_extras,
            'assinantesAtivos' => $this->assinaturas
                ->where('status', 'ativo')
                ->count(),
        ];
    }
}
