<?php

namespace App\Http\Controllers\Api\Platform;

use App\Enums\SaasBillingType;
use App\Http\Controllers\Controller;
use App\Models\SaasInvoice;
use App\Models\Tenant;
use App\Support\Platform\PlatformAudit;
use App\Support\SaasBilling\SaasBillingActionException;
use App\Support\SaasBilling\SaasInvoicePaymentService;
use App\Support\SaasBilling\SaasInvoicePresenter;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Faturas SaaS (cobranças da plataforma). O status financeiro vem do
 * provider/reconciliação — NUNCA se marca pending→paid pela interface. O admin
 * pode disponibilizar PIX ou boleto numa fatura em aberto (mesma cobrança, para
 * enviar ao dono); cobrança no cartão é só do dono, que autoriza.
 */
class SaasInvoiceController extends Controller
{
    public function __construct(private readonly SaasInvoicePaymentService $pagamentos) {}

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
        $saasInvoice->loadMissing('tenant');

        return response()->json($this->payload($saasInvoice) + [
            'history' => SaasInvoicePaymentService::historico($saasInvoice),
            'instructions' => $this->pagamentos->instrucoes($saasInvoice),
        ]);
    }

    /** Disponibiliza PIX ou boleto nesta fatura (sem mudar a preferência da assinatura). */
    public function paymentMethod(Request $request, SaasInvoice $saasInvoice)
    {
        $dados = $request->validate([
            'method' => ['required', Rule::in([SaasBillingType::Pix->value, SaasBillingType::Boleto->value])],
        ]);
        $tenant = Tenant::findOrFail($saasInvoice->tenant_id);

        try {
            $resultado = $this->pagamentos->escolher($tenant, $saasInvoice, SaasBillingType::from($dados['method']), [], [
                'type' => 'platform_admin', 'id' => (string) $request->user()->id,
            ]);
        } catch (SaasBillingActionException $e) {
            return response()->json(array_filter(['message' => $e->getMessage(), 'code' => $e->reason]), $e->status);
        }

        PlatformAudit::log($request->user()->id, 'saas_invoice_method_offered', 'saas_invoice', $saasInvoice->id, ['method' => $dados['method']]);
        $saasInvoice->refresh()->loadMissing('tenant');

        return response()->json($resultado + [
            'invoice' => $this->payload($saasInvoice) + ['history' => SaasInvoicePaymentService::historico($saasInvoice)],
        ]);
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
            'invoiceUrl' => $i->invoice_url,
            // 'extra' = cobrança avulsa (não é mensalidade).
            'purpose' => $i->purpose ?? SaasInvoice::PURPOSE_SUBSCRIPTION,
            'description' => $i->description,
        ] + SaasInvoicePresenter::formas($i);
    }
}
