<?php

namespace App\Http\Resources;

use App\Models\ListaEspera;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin ListaEspera */
class ListaEsperaResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $equipe = $request->user() instanceof User;

        return [
            'id' => $this->id,
            'clienteId' => $this->cliente_id,
            // Contato só para a equipe (o cliente já sabe os próprios dados).
            'clienteNome' => $equipe ? $this->cliente?->nome : null,
            'clienteTelefone' => $equipe ? $this->cliente?->telefone : null,
            'servicoId' => $this->servico_id,
            'servicoNome' => $this->servico?->nome,
            'duracaoMin' => $this->servico?->duracao_min,
            'barbeiroId' => $this->barbeiro_id,
            'barbeiroNome' => $this->barbeiro?->nome,
            'data' => $this->data->toDateString(),
            'periodo' => $this->periodo,
            'observacao' => $this->observacao,
            'status' => $this->status,
            'avisadoEm' => $this->avisado_em?->toIso8601String(),
            'criadoEm' => $this->created_at?->toIso8601String(),
        ];
    }
}
