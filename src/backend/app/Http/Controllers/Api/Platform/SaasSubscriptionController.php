<?php

namespace App\Http\Controllers\Api\Platform;

use App\Enums\SaasSubscriptionStatus;
use App\Http\Controllers\Controller;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use App\Support\SaasBilling\SaasBillingActionException;
use App\Support\SaasBilling\SaasBillingManager;
use App\Support\SaasBilling\SaasExtraChargeService;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

/**
 * Painel da plataforma: assinaturas/faturas dos tenants + ações administrativas
 * (trocar plano, conceder trial, suspender/reativar). Toda ação passa pelo
 * SaasBillingManager, que audita com o actor (platform_admin + id).
 */
class SaasSubscriptionController extends Controller
{
    /** Menor valor por cobrança aceito (o Asaas não emite cobrança abaixo disso). */
    private const VALOR_MINIMO = 5;

    private const MENSAGENS = [
        'precoCombinado.min' => 'O valor combinado precisa ser de pelo menos R$ 5,00.',
        'valor.min' => 'O valor combinado precisa ser de pelo menos R$ 5,00.',
        'valor.numeric' => 'Informe o valor em reais.',
        'motivo.required' => 'Explique o motivo do valor combinado (fica no histórico).',
        'motivo.required_with' => 'Explique o motivo do valor combinado (fica no histórico).',
        'motivo.min' => 'Explique o motivo com um pouco mais de detalhe.',
    ];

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
                    'purpose' => $i->purpose ?? SaasInvoice::PURPOSE_SUBSCRIPTION, 'description' => $i->description,
                    'emitida' => filled($i->provider_payment_id),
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
        $data = $request->validate([
            'saasPlanId' => ['required', 'string', 'exists:saas_plans,id'],
            // Valor combinado no plano novo (sem ele, vale o preço do plano).
            'precoCombinado' => ['nullable', 'numeric', 'min:'.self::VALOR_MINIMO, 'max:100000'],
            'motivo' => ['required_with:precoCombinado', 'nullable', 'string', 'min:5', 'max:500'],
        ], self::MENSAGENS);
        $plan = SaasPlan::findOrFail($data['saasPlanId']);
        $preco = isset($data['precoCombinado']) ? round((float) $data['precoCombinado'], 2) : null;

        // Mesmo lock da troca pelo dono e do valor combinado: uma por vez.
        $lock = Cache::lock('saas-plan-change:'.$tenant->id, 120);
        if (! $lock->get()) {
            return response()->json(['message' => 'Já há uma mudança de plano desta barbearia em andamento. Tente de novo em instantes.'], 409);
        }

        try {
            return $this->tentar(fn () => $this->resumo(
                $this->billing->changePlan($tenant, $plan, 'platform_admin', (string) $request->user()->id, $preco, $data['motivo'] ?? null)->loadMissing('saasPlan')
            ));
        } finally {
            $lock->release();
        }
    }

    /** Cobrança extra avulsa (consultoria etc.): não renova período nem bloqueia o acesso. */
    public function cobrancaExtra(Request $request, Tenant $tenant, SaasExtraChargeService $extras)
    {
        $data = $request->validate([
            'valor' => ['required', 'numeric', 'min:'.self::VALOR_MINIMO, 'max:100000'],
            'descricao' => ['required', 'string', 'min:5', 'max:255'],
            // "Hoje" no fuso das barbearias (à noite, em UTC, já seria amanhã).
            'vencimento' => ['required', 'date_format:Y-m-d', 'after_or_equal:'.SaasExtraChargeService::hoje()],
        ], [
            // Mensagens próprias da extra antes das gerais (o + não sobrescreve).
            'valor.min' => 'A cobrança precisa ser de pelo menos R$ 5,00.',
            'valor.required' => 'Informe o valor da cobrança.',
            'descricao.required' => 'Descreva a cobrança (aparece para o dono e no Asaas).',
            'descricao.min' => 'Descreva a cobrança com um pouco mais de detalhe.',
            'vencimento.after_or_equal' => 'O vencimento não pode ser no passado.',
        ] + self::MENSAGENS);

        try {
            $invoice = $extras->emitir($tenant, round((float) $data['valor'], 2), trim($data['descricao']),
                Carbon::parse($data['vencimento']), 'platform_admin', (string) $request->user()->id);
        } catch (SaasBillingActionException $e) {
            return response()->json(['message' => $e->getMessage(), 'code' => $e->reason], $e->status);
        }

        return response()->json([
            'id' => $invoice->id, 'status' => $invoice->status->value, 'amount' => $invoice->amount,
            'emitida' => filled($invoice->provider_payment_id),
        ], 201);
    }

    public function cancelarCobrancaExtra(Request $request, SaasInvoice $saasInvoice, SaasExtraChargeService $extras)
    {
        try {
            $invoice = $extras->cancelar($saasInvoice, 'platform_admin', (string) $request->user()->id);
        } catch (SaasBillingActionException $e) {
            return response()->json(['message' => $e->getMessage(), 'code' => $e->reason], $e->status);
        }

        return response()->json(['id' => $invoice->id, 'status' => $invoice->status->value]);
    }

    /** Valor combinado com a barbearia (null volta ao preço do plano). Vale para as próximas cobranças. */
    public function precoCombinado(Request $request, Tenant $tenant)
    {
        $data = $request->validate([
            'valor' => ['present', 'nullable', 'numeric', 'min:'.self::VALOR_MINIMO, 'max:100000'],
            'motivo' => ['required', 'string', 'min:5', 'max:500'],
        ], self::MENSAGENS);
        $valor = $data['valor'] !== null ? round((float) $data['valor'], 2) : null;

        return $this->tentar(fn () => $this->resumo(
            $this->billing->definirPrecoCombinado($tenant, $valor, trim($data['motivo']), 'platform_admin', (string) $request->user()->id)->loadMissing('saasPlan')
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
            'precoCombinado' => $s->contracted_price,
            'valorCobrado' => number_format($s->valorCobrado($s->saasPlan), 2, '.', ''),
        ];
    }
}
