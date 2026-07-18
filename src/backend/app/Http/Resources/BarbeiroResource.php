<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin \App\Models\Barbeiro */
class BarbeiroResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'nome' => $this->nome,
            'iniciais' => $this->iniciais,
            'cor' => $this->cor,
            'especialidades' => $this->especialidades,
            'notaMedia' => $this->nota_media,
            'avaliacoes' => $this->avaliacoes,
            'horario' => $this->horario,
            'ativo' => $this->ativo,
        ];
    }
}
