<?php

namespace App\Http\Resources;

use App\Models\Assinatura;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipBenefitVersions;
use App\Support\Memberships\MembershipEntitlementService;
use App\Support\Memberships\ProfessionalBenefitRule;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Assinatura */
class AssinanteResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        // Uso REAL do ciclo, calculado agora (a coluna uso_ciclo_label era um
        // texto fixo gravado na contratação e nunca atualizado).
        // Cancelada ainda dentro do período pago continua valendo: mostra o uso.
        $servico = app(MembershipEntitlementService::class);
        $fimPago = $this->status === 'cancelado' ? $servico->fimDoCicloPago($this->resource, app(CurrentTenant::class)->timezone()) : null;
        $resumo = in_array($this->status, ['ativo', 'inadimplente'], true) || ($fimPago !== null && $fimPago->isFuture())
            ? $servico->resumoDoCiclo($this->resource)
            : null;

        return [
            'id' => $this->id,
            'clienteId' => $this->cliente_id,
            'clienteNome' => $this->cliente?->nome,
            'planoId' => $this->plano_id,
            'benefitVersionId' => $this->benefit_version_id,
            'contractedBenefits' => app(MembershipBenefitVersions::class)->items($this->resource)->map(fn ($item) => [
                'servicoId' => $item->servico_id, 'servicoNome' => $item->servico_nome,
                'quantidade' => $item->quantidade === null ? 'ilimitado' : $item->quantidade,
                'professionalRule' => $item->professional_rule ?? ProfessionalBenefitRule::any(),
            ])->values(),
            'planoNome' => $this->plano?->nome,
            'contractedPrice' => $this->contracted_price !== null ? (float) $this->contracted_price : null,
            'billingCycle' => $this->billing_cycle,
            'status' => $this->status,
            'usoCiclo' => $resumo,
            'usoCicloLabel' => $resumo ? self::rotulo($resumo['itens']) : '—',
            'proximaCobranca' => $this->proxima_cobranca,
            'nextDueDate' => optional($this->next_due_date)->format('Y-m-d'),
            'paymentMethod' => $this->card ? [
                'id' => $this->card->id,
                'brand' => $this->card->brand ?: 'Cartão',
                'lastFour' => $this->card->last_four,
            ] : null,
        ];
    }

    /**
     * Ex.: "Corte 2/4 · Barba 0/2 · Sobrancelha 1 (ilimitado)".
     *
     * @param  list<array{servicoNome: string, usados: int, limite: int|null}>  $itens
     */
    private static function rotulo(array $itens): string
    {
        if ($itens === []) {
            return 'Sem serviços no plano';
        }

        return collect($itens)->map(fn (array $i) => $i['limite'] === null
            ? "{$i['servicoNome']} {$i['usados']} (ilimitado)"
            : "{$i['servicoNome']} {$i['usados']}/{$i['limite']}"
        )->implode(' · ');
    }
}
