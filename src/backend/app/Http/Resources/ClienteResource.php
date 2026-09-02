<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin \App\Models\Cliente */
class ClienteResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return array_filter([
            'id' => $this->id,
            'nome' => $this->nome,
            'telefone' => $this->telefone,
            'email' => $this->email,
            'cpf' => $this->cpf,
            'clienteDesde' => optional($this->cliente_desde)->format('Y-m-d'),
            'visitas' => $this->visitas,
            'faltas' => $this->faltas,
            'observacoes' => $this->observacoes,
            'preferencias' => $this->preferencias,
            'planoId' => $this->plano_id,
            'fidelidadeSelos' => $this->fidelidade_selos,
            'creditos' => $this->creditos,
            // Indica se já existe senha definida — a área do cliente usa isto
            // para pedir (ou não) a senha atual ao trocar. Nunca expõe a senha.
            'temSenha' => filled($this->password),
        ], fn ($v) => $v !== null);
    }
}
