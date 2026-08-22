<?php

namespace App\Http\Controllers\Api\Platform;

use App\Enums\SaasSubscriptionStatus;
use App\Http\Controllers\Controller;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use App\Support\SaasBilling\SaasBillingManager;
use Illuminate\Http\Request;

/**
 * Painel da plataforma: assinaturas/faturas dos tenants + ações administrativas
 * (trocar plano, conceder trial, suspender/reativar). Toda ação passa pelo
 * SaasBillingManager, que audita com o actor (platform_admin + id).
 */
class SaasSubscriptionController extends Controller
{
    public function __construct(private readonly SaasBillingManager $billing) {}

    public function index(Request $request)
    {
        $perPage = min((int) $request->integer('perPage', 20), 100);

        $page = SaasSubscription::query()
            ->with(['tenant', 'saasPlan'])
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('planoId'), fn ($q) => $q->where('saas_plan_id', $request->string('planoId')))
            ->when($request->filled('tenantId'), fn ($q) => $q->where('tenant_id', $request->string('tenantId')))
            ->orderByDesc('created_at')
            ->paginate($perPage)
            ->through(fn (SaasSubscription $s) => $this->resumo($s));

        return response()->json($page);
    }

    /** Inadimplentes: past_due (em grace) e suspended. */
    public function delinquentes()
    {
        return response()->json(
            SaasSubscription::with(['tenant', 'saasPlan'])
                ->whereIn('status', [SaasSubscriptionStatus::PastDue->value, SaasSubscriptionStatus::Suspended->value])
                ->orderByDesc('created_at')->get()
                ->map(fn (SaasSubscription $s) => $this->resumo($s))
        );
    }

    public function tenant(Tenant $tenant)
    {
        $sub = $tenant->currentSaasSubscription();

        return response()->json([
            'subscription' => $sub ? $this->resumo($sub->loadMissing(['tenant', 'saasPlan'])) : null,
            'invoices' => SaasInvoice::where('tenant_id', $tenant->id)->orderByDesc('created_at')->get()
                ->map(fn (SaasInvoice $i) => [
                    'id' => $i->id, 'amount' => $i->amount, 'status' => $i->status->value,
                    'dueAt' => $i->due_at?->toIso8601String(), 'paidAt' => $i->paid_at?->toIso8601String(),
                ]),
        ]);
    }

    public function subscribe(Request $request, Tenant $tenant)
    {
        $data = $request->validate(['saasPlanId' => ['required', 'string', 'exists:saas_plans,id']]);
        $plan = SaasPlan::findOrFail($data['saasPlanId']);

        return $this->tentar(fn () => $this->resumo(
            $this->billing->subscribe($tenant, $plan, 'platform_admin', $request->user()->id)->loadMissing('saasPlan')
        ));
    }

    public function changePlan(Request $request, Tenant $tenant)
    {
        $data = $request->validate(['saasPlanId' => ['required', 'string', 'exists:saas_plans,id']]);
        $plan = SaasPlan::findOrFail($data['saasPlanId']);

        return $this->tentar(fn () => $this->resumo(
            $this->billing->changePlan($tenant, $plan, 'platform_admin', $request->user()->id)->loadMissing('saasPlan')
        ));
    }

    public function grantTrial(Request $request, Tenant $tenant)
    {
        $data = $request->validate([
            'saasPlanId' => ['required', 'string', 'exists:saas_plans,id'],
            'dias' => ['required', 'integer', 'min:1', 'max:365'],
        ]);
        $plan = SaasPlan::findOrFail($data['saasPlanId']);

        return $this->tentar(fn () => $this->resumo(
            $this->billing->grantTrial($tenant, $plan, $data['dias'], 'platform_admin', $request->user()->id)->loadMissing('saasPlan')
        ));
    }

    public function suspend(Request $request, Tenant $tenant)
    {
        return $this->tentar(fn () => $this->resumo(
            $this->billing->suspend($tenant, 'platform_admin', $request->user()->id)->loadMissing('saasPlan')
        ));
    }

    public function reactivate(Request $request, Tenant $tenant)
    {
        return $this->tentar(fn () => $this->resumo(
            $this->billing->reactivate($tenant, 'platform_admin', $request->user()->id)->loadMissing('saasPlan')
        ));
    }

    private function tentar(callable $acao)
    {
        try {
            return response()->json($acao());
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }

    private function resumo(SaasSubscription $s): array
    {
        return [
            'id' => $s->id,
            'tenantId' => $s->tenant_id,
            'tenantNome' => $s->tenant?->nome,
            'saasPlanId' => $s->saas_plan_id,
            'planoNome' => $s->saasPlan?->nome,
            'status' => $s->status->value,
            'trialEndsAt' => $s->trial_ends_at?->toIso8601String(),
            'currentPeriodEnd' => $s->current_period_end?->toIso8601String(),
            'gracePeriodEndsAt' => $s->grace_period_ends_at?->toIso8601String(),
            'cancelledAt' => $s->cancelled_at?->toIso8601String(),
        ];
    }
}
