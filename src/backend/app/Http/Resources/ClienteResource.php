<?php

namespace App\Http\Resources;

use App\Models\Cliente;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Cliente */
class ClienteResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return array_filter([
            'id' => $this->id,
            'nome' => $this->nome,
            'telefone' => $this->telefone,
            'telefoneVerificado' => filled($this->telefone_verificado_em),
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
