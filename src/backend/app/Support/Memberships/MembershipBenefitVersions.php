<?php

namespace App\Support\Memberships;

use App\Models\Assinatura;
use App\Models\Plano;
use App\Models\PlanoBenefitVersion;
use App\Models\PlanoServico;
use Illuminate\Support\Collection;

class MembershipBenefitVersions
{
    /** Caller holds the plan row, never subscription rows. Capture before replacing its live items. */
    public function preserveLegacy(Plano $plan): void
    {
        if ($plan->benefit_version_id === null) {
            PlanoBenefitVersion::firstOrCreate(['plano_id' => $plan->id, 'number' => 0], ['items' => $this->snapshot($plan)]);
        }
    }

    public function publish(Plano $plan): void
    {
        $number = (int) PlanoBenefitVersion::where('plano_id', $plan->id)->max('number') + 1;
        $version = PlanoBenefitVersion::create(['plano_id' => $plan->id, 'number' => $number, 'items' => $this->snapshot($plan)]);
        $plan->update(['benefit_version_id' => $version->id]);
    }

    /** Capture BEFORE provider calls. No plan lock after a subscription/customer lock. */
    public function currentId(Plano $plan): ?int
    {
        return Plano::withTrashed()->whereKey($plan->id)->value('benefit_version_id');
    }

    public function items(Assinatura $subscription): Collection
    {
        if (! Plano::withTrashed()->whereKey($subscription->plano_id)->where('tenant_id', $subscription->tenant_id)->exists()) {
            return collect();
        }
        $query = fn () => PlanoBenefitVersion::where('plano_id', $subscription->plano_id)
            ->where('tenant_id', $subscription->tenant_id);
        if ($subscription->benefit_version_id !== null) {
            $version = $query()->whereKey($subscription->benefit_version_id)->first();

            return $this->hydrate($version);
        }
        $legacy = $query()->where('number', 0)->first();
        if ($legacy) {
            return $this->hydrate($legacy);
        }
        // RC double-read closes first-edit races without AS -> plan locks, and
        // deliberately avoids an eager-loaded, potentially stale relationship.
        $items = PlanoServico::where('plano_id', $subscription->plano_id)->get();
        $legacy = $query()->where('number', 0)->first();

        return $legacy ? $this->hydrate($legacy) : $items;
    }

    private function hydrate(?PlanoBenefitVersion $version): Collection
    {
        return collect($version?->items ?? [])->map(fn ($item) => new PlanoServico(array_merge($item, ['benefit_version_id' => $version->id])));
    }

    private function snapshot(Plano $plan): array
    {
        return $plan->itens()->get()->map(fn (PlanoServico $i) => $i->only(['servico_id', 'servico_nome', 'quantidade', 'professional_rule']))->all();
    }
}
