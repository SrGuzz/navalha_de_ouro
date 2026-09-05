<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Visão REDIGIDA de um agendamento — só o que a grade de horários precisa
 * (barbeiro, início, duração, status), SEM nenhum dado pessoal de terceiros.
 * Usada quando um CLIENTE consulta a ocupação do dia (wizard de agendamento):
 * ele vê os horários ocupados, nunca de quem.
 *
 * @mixin \App\Models\Agendamento
 */
class AgendamentoOcupacaoResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'barbeiroId' => $this->barbeiro_id,
            'inicioMin' => (int) $this->inicio_min,
            'duracaoMin' => (int) $this->duracao_min,
            'status' => $this->status,
        ];
    }
}
