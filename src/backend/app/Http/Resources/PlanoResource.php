<?php

namespace App\Http\Resources;

use App\Models\Plano;
use App\Support\Memberships\ProfessionalBenefitRule;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Plano */
class PlanoResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'benefitVersionId' => $this->benefit_version_id,
            'nome' => $this->nome,
            'precoMensal' => $this->preco_mensal,
            'ciclo' => $this->ciclo,
            'ativo' => (bool) ($this->ativo ?? true),
            'servicosIncluidos' => $this->itens->map(fn ($item) => [
                'servicoId' => $item->servico_id,
                'servicoNome' => $item->servico_nome,
                'quantidade' => $item->quantidade === null ? 'ilimitado' : $item->quantidade,
                'professionalRule' => $item->professional_rule ?? ProfessionalBenefitRule::any(),
            ])->values(),
            'beneficiosExtras' => $this->beneficios_extras,
            'assinantesAtivos' => $this->assinaturas
                ->where('status', 'ativo')
                ->count(),
        ];
    }
}
