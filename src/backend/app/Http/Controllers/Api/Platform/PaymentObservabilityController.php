<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\Payment;
use App\Models\Scopes\TenantScope;
use App\Support\Payments\RefundView;
use Illuminate\Http\Request;

/**
 * Observabilidade dos PAGAMENTOS dos clientes (Fase E — cliente → barbearia).
 * Somente leitura. Domínio SEPARADO de saas_invoices (cobrança da plataforma).
 * Consulta administrativa usa BYPASS EXPLÍCITO do TenantScope (não desliga o
 * isolamento globalmente).
 */
class PaymentObservabilityController extends Controller
{
    public function index(Request $request)
    {
        $request->validate(['refundStatus' => ['nullable', 'in:requested,pending,completed,failed']]);
        $perPage = min((int) $request->integer('perPage', 20), 100);

        $page = Payment::withoutGlobalScope(TenantScope::class) // bypass explícito
            ->with(['tenant', 'cliente', 'refundOperation'])
            ->when($request->filled('tenantId'), fn ($q) => $q->where('tenant_id', $request->string('tenantId')))
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('refundStatus'), fn ($q) => $q->where(function ($q) use ($request) {
                $q->whereHas('refundOperation', fn ($q) => $q->where('status', $request->string('refundStatus')));
                if ($request->string('refundStatus')->toString() === 'pending') {
                    $q->orWhere(fn ($q) => $q->whereDoesntHave('refundOperation')->where('status', 'refunded'));
                }
            }))
            ->orderByDesc('created_at')
            ->paginate($perPage)
            ->through(fn (Payment $p) => [
                'id' => $p->id,
                'tenantId' => $p->tenant_id,
                'tenantNome' => $p->tenant?->nome,
                'clienteId' => $p->cliente_id,
                'clienteNome' => $p->cliente?->nome,
                'agendamentoId' => $p->agendamento_id,
                'amount' => $p->amount,
                'method' => $p->method->value,
                'status' => $p->status->value,
                'provider' => $p->provider,
                'criadoEm' => $p->created_at?->toIso8601String(),
            ] + RefundView::forPayment($p));

        return response()->json($page);
    }
}
