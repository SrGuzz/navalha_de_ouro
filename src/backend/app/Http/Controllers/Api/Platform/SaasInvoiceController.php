<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\SaasInvoice;
use Illuminate\Http\Request;

/**
 * Faturas SaaS (cobranças da plataforma). Somente leitura: o status financeiro
 * vem do provider/reconciliação — NUNCA se marca pending→paid pela interface.
 */
class SaasInvoiceController extends Controller
{
    public function index(Request $request)
    {
        $perPage = min((int) $request->integer('perPage', 20), 100);

        $page = SaasInvoice::query()
            ->with(['tenant'])
            ->when($request->filled('tenantId'), fn ($q) => $q->where('tenant_id', $request->string('tenantId')))
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('subscriptionId'), fn ($q) => $q->where('saas_subscription_id', $request->string('subscriptionId')))
            ->orderByDesc('created_at')
            ->paginate($perPage)
            ->through(fn (SaasInvoice $i) => $this->payload($i));

        return response()->json($page);
    }

    public function show(SaasInvoice $saasInvoice)
    {
        return response()->json($this->payload($saasInvoice->loadMissing('tenant')));
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(SaasInvoice $i): array
    {
        return [
            'id' => $i->id,
            'tenantId' => $i->tenant_id,
            'tenantNome' => $i->tenant?->nome,
            'saasSubscriptionId' => $i->saas_subscription_id,
            'amount' => $i->amount,
            'status' => $i->status->value,
            'provider' => $i->provider,
            'providerPaymentId' => $i->provider_payment_id,
            'dueAt' => $i->due_at?->toIso8601String(),
            'paidAt' => $i->paid_at?->toIso8601String(),
        ];
    }
}
