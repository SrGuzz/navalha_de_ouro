<?php

namespace App\Http\Resources;

use App\Models\Cliente;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Cliente */
class ClienteResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        // Notas internas são da equipe: nunca vão para o próprio cliente
        // (área da conta, login) — podem conter "não agendar sem sinal" etc.
        $equipe = $request->user() instanceof User;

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
            'observacoes' => $equipe ? $this->observacoes : null,
            'observacoesAtualizadasEm' => $equipe ? $this->observacoes_atualizadas_em?->toIso8601String() : null,
            'observacoesAtualizadasPor' => $equipe ? $this->observacoes_atualizadas_por : null,
            'preferencias' => $equipe ? $this->preferencias : null,
            'planoId' => $this->plano_id,
            'fidelidadeSelos' => $this->fidelidade_selos,
            'creditos' => $this->creditos,
            // Indica se já existe senha definida — a área do cliente usa isto
            // para pedir (ou não) a senha atual ao trocar. Nunca expõe a senha.
            'temSenha' => filled($this->password),
            // O próprio cliente sabe que está bloqueado (a tela explica); o motivo é da equipe.
            'bloqueado' => $this->bloqueado_em !== null,
            'bloqueadoEm' => $equipe ? $this->bloqueado_em?->toIso8601String() : null,
            'bloqueioMotivo' => $equipe ? $this->bloqueio_motivo : null,
        ], fn ($v) => $v !== null);
    }
}
