<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\SaasInvoice;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\PlanFeatureManager;
use App\Support\SaasBilling\SubscriptionGate;
use App\Support\SaasBilling\UsageLimitManager;

/**
 * Área de billing do TENANT (self-service). Fica acessível MESMO com assinatura
 * suspensa (whitelist do CheckTenantSubscription) — para o tenant conseguir
 * regularizar/ver o plano.
 */
class BillingController extends Controller
{
    public function show()
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $sub = $tenant->currentSaasSubscription();
        $plan = PlanFeatureManager::for($tenant)->plan();

        $invoices = $sub
            ? SaasInvoice::where('saas_subscription_id', $sub->id)->orderByDesc('created_at')->get()
            : collect();

        return response()->json([
            'access' => SubscriptionGate::for($tenant)->allowsPlatformAccess(),
            'subscription' => $sub ? [
                'id' => $sub->id,
                'status' => $sub->status->value,
                'trialEndsAt' => $sub->trial_ends_at?->toIso8601String(),
                'currentPeriodEnd' => $sub->current_period_end?->toIso8601String(),
                'gracePeriodEndsAt' => $sub->grace_period_ends_at?->toIso8601String(),
                'cancelledAt' => $sub->cancelled_at?->toIso8601String(),
            ] : null,
            'plan' => $plan ? [
                'id' => $plan->id,
                'nome' => $plan->nome,
                'preco' => $plan->preco,
                'billingInterval' => $plan->billingInterval()->value,
            ] : null,
            'usage' => [
                'barbers' => UsageLimitManager::for($tenant)->usage('barbers'),
                'users' => UsageLimitManager::for($tenant)->usage('users'),
                'clients' => UsageLimitManager::for($tenant)->usage('clients'),
                'whatsapp_messages' => UsageLimitManager::for($tenant)->usage('whatsapp_messages'),
            ],
            'invoices' => $invoices->map(fn (SaasInvoice $i) => [
                'id' => $i->id,
                'amount' => $i->amount,
                'status' => $i->status->value,
                'dueAt' => $i->due_at?->toIso8601String(),
                'paidAt' => $i->paid_at?->toIso8601String(),
            ]),
        ]);
    }
}
