<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin \App\Models\Servico */
class ServicoResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'nome' => $this->nome,
            'duracaoMin' => $this->duracao_min,
            'preco' => $this->preco,
            'comissaoPct' => $this->comissao_pct,
            'tipo' => $this->tipo,
            'ativo' => $this->ativo,
            'cobrePorAssinatura' => $this->cobre_por_assinatura,
            // Concluir este serviço credita selo de fidelidade (padrão: sim).
            'contaFidelidade' => (bool) ($this->conta_fidelidade ?? true),
        ];
    }
}
