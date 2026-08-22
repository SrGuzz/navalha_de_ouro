<?php

namespace App\Http\Controllers\Api\Platform;

use App\Enums\SaasInvoiceStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Enums\TenantStatus;
use App\Http\Controllers\Controller;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use Illuminate\Support\Facades\DB;

/**
 * Visão geral do SaaS. Tudo por AGREGAÇÃO no banco (COUNT/SUM/GROUP BY) — nunca
 * carrega coleções para contar. Tenant/SaasPlan/SaasSubscription não são
 * tenant-scoped (domínio de plataforma).
 */
class DashboardController extends Controller
{
    public function index()
    {
        // Contagem de assinaturas por status em UMA query.
        $subsPorStatus = SaasSubscription::query()
            ->select('status', DB::raw('count(*) as total'))
            ->groupBy('status')->pluck('total', 'status');

        $invoicesPorStatus = SaasInvoice::query()
            ->select('status', DB::raw('count(*) as total'))
            ->groupBy('status')->pluck('total', 'status');

        return response()->json([
            'tenants' => [
                'total' => Tenant::where('is_system', false)->count(),
                'ativos' => Tenant::where('is_system', false)->where('status', TenantStatus::Active->value)->count(),
                'inativos' => Tenant::where('is_system', false)->where('status', TenantStatus::Inactive->value)->count(),
                'suspensos' => Tenant::where('is_system', false)->where('status', TenantStatus::Suspended->value)->count(),
                'cancelados' => Tenant::where('is_system', false)->where('status', TenantStatus::Canceled->value)->count(),
            ],
            'subscriptions' => [
                'total' => (int) $subsPorStatus->sum(),
                'trialing' => (int) ($subsPorStatus[SaasSubscriptionStatus::Trialing->value] ?? 0),
                'active' => (int) ($subsPorStatus[SaasSubscriptionStatus::Active->value] ?? 0),
                'pastDue' => (int) ($subsPorStatus[SaasSubscriptionStatus::PastDue->value] ?? 0),
                'suspended' => (int) ($subsPorStatus[SaasSubscriptionStatus::Suspended->value] ?? 0),
                'canceled' => (int) ($subsPorStatus[SaasSubscriptionStatus::Canceled->value] ?? 0),
            ],
            'invoices' => [
                'pending' => (int) ($invoicesPorStatus[SaasInvoiceStatus::Pending->value] ?? 0),
                'paid' => (int) ($invoicesPorStatus[SaasInvoiceStatus::Paid->value] ?? 0),
            ],
            'saasPlans' => SaasPlan::count(),
            // MRR: assinaturas ativas × preço do plano (anual normalizado p/ mês).
            'mrr' => $this->mrr(),
        ]);
    }

    /** Receita recorrente mensal estimada, por agregação no banco. */
    private function mrr(): string
    {
        $valor = SaasSubscription::query()
            ->join('saas_plans', 'saas_plans.id', '=', 'saas_subscriptions.saas_plan_id')
            ->where('saas_subscriptions.status', SaasSubscriptionStatus::Active->value)
            ->selectRaw("COALESCE(SUM(CASE WHEN saas_plans.billing_interval = 'yearly' THEN saas_plans.preco / 12 ELSE saas_plans.preco END), 0) as mrr")
            ->value('mrr');

        return number_format((float) $valor, 2, '.', '');
    }
}
