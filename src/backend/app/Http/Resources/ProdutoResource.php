<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin \App\Models\Produto */
class ProdutoResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return array_filter([
            'id' => $this->id,
            'nome' => $this->nome,
            'categoria' => $this->categoria,
            'quantidade' => $this->quantidade,
            'minimo' => $this->minimo,
            'custo' => $this->custo,
            'venda' => $this->venda,
        ], fn ($v) => $v !== null);
    }
}
