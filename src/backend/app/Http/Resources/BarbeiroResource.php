<?php

namespace App\Http\Resources;

use App\Models\Barbeiro;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Barbeiro */
class BarbeiroResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'nome' => $this->nome,
            'iniciais' => $this->iniciais,
            'cor' => $this->cor,
            // Foto enviada ou, sem ela, a da conta Google do profissional.
            'fotoUrl' => $this->fotoUrl(),
            'fotoPropria' => $this->foto !== null,
            'especialidades' => $this->especialidades,
            'notaMedia' => $this->nota_media,
            'avaliacoes' => $this->avaliacoes,
            // Rótulo legível derivado da escala estruturada abaixo.
            'horario' => $this->horario,
            'diasTrabalho' => $this->diasTrabalho(),
            'inicioMin' => $this->inicio_min,
            'fimMin' => $this->fim_min,
            'intervaloInicioMin' => $this->intervalo_inicio_min,
            'intervaloFimMin' => $this->intervalo_fim_min,
            'ativo' => $this->ativo,
        ];
    }
}
