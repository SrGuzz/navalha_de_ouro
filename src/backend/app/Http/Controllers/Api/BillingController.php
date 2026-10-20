<?php

namespace App\Http\Controllers\Api;

use App\Enums\SaasBillingType;
use App\Enums\SaasInvoiceStatus;
use App\Http\Controllers\Controller;
use App\Models\SaasBillingProfile;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\Tenant;
use App\Models\User;
use App\Rules\BrazilianPhone;
use App\Rules\CpfCnpj;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\PlanFeatureManager;
use App\Support\SaasBilling\SaasBillingActionException;
use App\Support\SaasBilling\SaasBillingSelfService;
use App\Support\SaasBilling\SaasInvoicePaymentService;
use App\Support\SaasBilling\SaasInvoicePresenter;
use App\Support\SaasBilling\SaasPlanChangeService;
use App\Support\SaasBilling\SubscriptionGate;
use App\Support\SaasBilling\UsageLimitManager;
use App\Support\WhatsApp\PhoneNumber;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

/**
 * Área de billing do TENANT (self-service da mensalidade barbearia → plataforma).
 * Fica acessível MESMO com assinatura suspensa (whitelist do
 * CheckTenantSubscription) — para o dono conseguir regularizar. Somente o dono
 * gerencia (grupo tenant_staff:dono), exceto `status`, que qualquer membro da
 * equipe consulta para saber se o painel está restrito.
 *
 * Nunca devolve token de cartão, CPF/CNPJ completo ou dados do provider além do
 * necessário para pagar (links/QR/linha digitável da própria fatura).
 */
class BillingController extends Controller
{
    public function __construct(
        private readonly SaasBillingSelfService $self,
        private readonly SaasInvoicePaymentService $pagamentos,
        private readonly SaasPlanChangeService $planos,
    ) {}

    public function show()
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $sub = $tenant->currentSaasSubscription();
        $plan = PlanFeatureManager::for($tenant)->plan();
        $perfil = SaasBillingProfile::where('tenant_id', $tenant->id)->where('provider', config('saas_billing.provider'))->first();

        // Mensalidades da assinatura atual + cobranças extras da barbearia.
        $invoices = SaasInvoice::where(fn ($q) => $q
            ->when($sub, fn ($q) => $q->where('saas_subscription_id', $sub->id))
            ->orWhere(fn ($q) => $q->where('tenant_id', $tenant->id)->where('purpose', SaasInvoice::PURPOSE_EXTRA)))
            ->visivelAoDono()
            ->orderByDesc('created_at')->get();
        $pago = $plan && (float) $plan->preco > 0;

        // Próximo vencimento: fatura em aberto mais antiga ou, sem ela, o fim do
        // trial/período vigente (quando a próxima cobrança é emitida).
        $proximoVencimento = null;
        if ($sub && $pago) {
            $proximoVencimento = SaasInvoice::where('saas_subscription_id', $sub->id)
                ->whereIn('status', [SaasInvoiceStatus::Pending->value, SaasInvoiceStatus::Expired->value])
                ->orderBy('due_at')->value('due_at');
            $proximoVencimento = $proximoVencimento ? Carbon::parse($proximoVencimento)
                : ($sub->trial_ends_at?->isFuture() ? $sub->trial_ends_at : $sub->current_period_end);
        }

        return response()->json([
            'access' => SubscriptionGate::for($tenant)->allowsPlatformAccess(),
            'restriction' => SubscriptionGate::for($tenant)->situacao(),
            'subscription' => $sub ? [
                'id' => $sub->id,
                'status' => $sub->status->value,
                'trialEndsAt' => $sub->trial_ends_at?->toIso8601String(),
                'currentPeriodStart' => $sub->current_period_start?->toIso8601String(),
                'currentPeriodEnd' => $sub->current_period_end?->toIso8601String(),
                'gracePeriodEndsAt' => $sub->grace_period_ends_at?->toIso8601String(),
                'cancelledAt' => $sub->cancelled_at?->toIso8601String(),
                'nextDueAt' => $proximoVencimento?->toIso8601String(),
                // Rebaixamento agendado para o fim do período pago.
                'scheduledChange' => $sub->trocaAgendada() ? [
                    'planId' => $sub->pending_saas_plan_id,
                    'planName' => SaasPlan::find($sub->pending_saas_plan_id)?->nome,
                    'effectiveAt' => $sub->pending_plan_effective_at?->toIso8601String(),
                ] : null,
                'recurrenceReady' => ! $pago || filled($sub->provider_subscription_id),
                'setupIssue' => $pago && ! $sub->provider_subscription_id ? $this->problemaConfiguracao($sub->remote_setup_error) : null,
            ] : null,
            'plan' => $plan ? [
                'id' => $plan->id,
                'nome' => $plan->nome,
                'preco' => $plan->preco,
                // O que a barbearia paga por período (valor combinado com a AW Code, se houver).
                // Filial coberta não vê o valor combinado da matriz (só o preço do plano).
                'valorCobrado' => number_format($sub ? $sub->valorCobrado($plan) : (float) $plan->preco, 2, '.', ''),
                'valorCombinado' => (bool) $sub?->temPrecoCombinado(),
                'billingInterval' => $plan->billingInterval()->value,
                'free' => ! $pago,
            ] : null,
            'paymentMethod' => $this->formaPagamento($perfil),
            'billingProfile' => $this->dadosCobranca($tenant, $perfil),
            'usage' => [
                'barbers' => UsageLimitManager::for($tenant)->usage('barbers'),
                'users' => UsageLimitManager::for($tenant)->usage('users'),
                'clients' => UsageLimitManager::for($tenant)->usage('clients'),
                'whatsapp_messages' => UsageLimitManager::for($tenant)->usage('whatsapp_messages'),
            ],
            'invoices' => $invoices->map(fn (SaasInvoice $i) => $this->fatura($i)),
            // Filial paga pela matriz: só o nome dela (nunca faturas ou valor da matriz).
            'coberta' => $tenant->coberta() ? ['matrizNome' => $tenant->pagador?->nome] : null,
            // Matriz: unidades cuja mensalidade está incluída na dela.
            'unidadesCobertas' => Tenant::where('saas_billing_owner_id', $tenant->id)->orderBy('nome')->pluck('nome')->values(),
        ]);
    }

    /** Situação de acesso para qualquer membro da equipe (painel restrito ou não). */
    public function status(Request $request)
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $user = $request->user();

        return response()->json(SubscriptionGate::for($tenant)->situacao() + [
            // Permissão vem da identidade autenticada (papel no servidor).
            'canManage' => $user instanceof User && $user->hasRole('dono'),
            // Nome da matriz que paga esta unidade (o aviso manda falar com ela).
            'coberta' => $tenant->coberta() ? $tenant->pagador?->nome : null,
        ]);
    }

    /** Histórico completo (todas as assinaturas do tenant, inclusive anteriores). */
    public function invoices()
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $atual = $tenant->currentSaasSubscription()?->id;

        $pagina = SaasInvoice::where('tenant_id', $tenant->id)
            ->visivelAoDono()
            ->with('subscription:id,saas_plan_id')
            ->orderByDesc('due_at')->orderByDesc('created_at')
            ->paginate(10);

        $planos = SaasPlan::whereIn('id', $pagina->getCollection()->pluck('subscription.saas_plan_id')->filter()->unique())
            ->pluck('nome', 'id');

        return response()->json([
            'data' => $pagina->getCollection()->map(fn (SaasInvoice $i) => $this->fatura($i) + [
                'planName' => $planos[$i->subscription?->saas_plan_id] ?? null,
                // Extra não pertence a contrato nenhum.
                'currentContract' => $i->ehExtra() ? null : $i->saas_subscription_id === $atual,
            ])->values(),
            'meta' => [
                'currentPage' => $pagina->currentPage(),
                'lastPage' => $pagina->lastPage(),
                'perPage' => $pagina->perPage(),
                'total' => $pagina->total(),
            ],
        ]);
    }

    /** Detalhe de UMA fatura do tenant + instruções de pagamento (2ª via). */
    public function invoice(string $invoice)
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $fatura = $this->faturaDoTenant($tenant, $invoice);

        $instrucoes = $this->pagamentos->instrucoes($fatura);
        $fatura->refresh();
        $plano = SaasPlan::find($fatura->subscription?->saas_plan_id);

        return response()->json($this->fatura($fatura) + [
            'planName' => $plano?->nome,
            'currentContract' => $fatura->ehExtra() ? null : $fatura->saas_subscription_id === $tenant->currentSaasSubscription()?->id,
            'instructions' => $instrucoes,
            'history' => SaasInvoicePaymentService::historico($fatura),
        ]);
    }

    /** Planos que o dono pode contratar, com o efeito e os bloqueios calculados no servidor. */
    public function plans()
    {
        return response()->json($this->planos->opcoes(app(CurrentTenant::class)->getOrFail()));
    }

    /** Troca o plano da plataforma (mesma regra do painel da plataforma). */
    public function changePlan(Request $request)
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $dados = $request->validate([
            'saasPlanId' => ['required', 'string', Rule::exists('saas_plans', 'id')->where('ativo', true)],
        ], [
            'saasPlanId.exists' => 'Este plano não está disponível.',
        ]);
        $plano = SaasPlan::findOrFail($dados['saasPlanId']);

        return $this->executar(fn () => response()->json(
            $this->planos->trocar($tenant, $plano, (string) $request->user()?->id)
        ));
    }

    /** Desiste do rebaixamento agendado e continua no plano atual. */
    public function cancelScheduledPlan(Request $request)
    {
        $tenant = app(CurrentTenant::class)->getOrFail();

        return $this->executar(fn () => response()->json(
            $this->planos->cancelarAgendamento($tenant, (string) $request->user()?->id)
        ));
    }

    public function updateProfile(Request $request)
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $phone = $request->input('phone');
        if (is_string($phone) && PhoneNumber::isValid($phone)) {
            $request->merge(['phone' => PhoneNumber::format($phone)]);
        }
        $dados = $request->validate([
            'name' => ['required', 'string', 'min:3', 'max:120'],
            'email' => ['required', 'email', 'max:120'],
            'cpfCnpj' => ['required', 'string', 'max:20', new CpfCnpj],
            'postalCode' => ['required', 'string', 'regex:/^\d{5}-?\d{3}$/'],
            'addressNumber' => ['required', 'string', 'max:20'],
            'phone' => ['required', 'string', 'max:20', new BrazilianPhone],
        ], [
            'postalCode.regex' => 'CEP inválido.',
        ]);
        $dados['cpfCnpj'] = CpfCnpj::digits($dados['cpfCnpj']);
        $dados['postalCode'] = preg_replace('/\D/', '', $dados['postalCode']);
        $dados['phone'] = PhoneNumber::nationalDigits($dados['phone']);

        return $this->executar(function () use ($tenant, $dados, $request) {
            $perfil = $this->self->atualizarDadosCobranca($tenant, $dados, (string) $request->user()?->id);

            return response()->json([
                'message' => 'Dados de cobrança salvos.',
                'billingProfile' => $this->dadosCobranca($tenant, $perfil),
            ]);
        });
    }

    public function updatePaymentMethod(Request $request)
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $dados = $request->validate([
            'billingType' => ['required', Rule::enum(SaasBillingType::class)],
            'consent' => ['nullable', 'boolean'],
            'card' => ['nullable', 'array'],
            'card.number' => ['required_with:card', 'string', 'regex:/^[\d ]{13,23}$/'],
            'card.holderName' => ['required_with:card', 'string', 'min:3', 'max:80'],
            'card.expiryMonth' => ['required_with:card', 'regex:/^(0?[1-9]|1[0-2])$/'],
            'card.expiryYear' => ['required_with:card', 'digits_between:2,4'],
            'card.ccv' => ['required_with:card', 'digits_between:3,4'],
        ], [
            'card.number.regex' => 'Número do cartão inválido.',
            'card.expiryMonth.regex' => 'Mês de validade inválido.',
        ]);
        $tipo = SaasBillingType::from($dados['billingType']);
        $cartao = $tipo === SaasBillingType::CreditCard && ! empty($dados['card']) ? array_map('strval', $dados['card']) : null;

        return $this->executar(function () use ($tenant, $tipo, $cartao, $dados, $request) {
            $resultado = $this->self->definirFormaPagamento(
                $tenant, $tipo, $cartao, (bool) ($dados['consent'] ?? false), (string) $request->ip(), (string) $request->user()?->id,
            );

            return response()->json($resultado + ['paymentMethod' => $this->formaPagamento($this->self->perfil($tenant))]);
        });
    }

    /**
     * Escolher como pagar UMA fatura em aberto (PIX, boleto ou cartão), na mesma
     * cobrança. Não altera a preferência da assinatura.
     */
    public function pay(Request $request, string $invoice)
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $fatura = $this->faturaDoTenant($tenant, $invoice);
        $dados = $request->validate([
            'method' => ['required', Rule::enum(SaasBillingType::class)],
            'consent' => ['nullable', 'boolean'],
            'card' => ['nullable', 'array'],
            'card.number' => ['required_with:card', 'string', 'regex:/^[\d ]{13,23}$/'],
            'card.holderName' => ['required_with:card', 'string', 'min:3', 'max:80'],
            'card.expiryMonth' => ['required_with:card', 'regex:/^(0?[1-9]|1[0-2])$/'],
            'card.expiryYear' => ['required_with:card', 'digits_between:2,4'],
            'card.ccv' => ['required_with:card', 'digits_between:3,4'],
        ], [
            'card.number.regex' => 'Número do cartão inválido.',
            'card.expiryMonth.regex' => 'Mês de validade inválido.',
        ]);
        $meio = SaasBillingType::from($dados['method']);

        return $this->executar(function () use ($tenant, $fatura, $meio, $dados, $request) {
            $resultado = $this->pagamentos->escolher($tenant, $fatura, $meio, [
                'card' => $meio === SaasBillingType::CreditCard && ! empty($dados['card']) ? array_map('strval', $dados['card']) : null,
                'consent' => (bool) ($dados['consent'] ?? false),
            ], ['type' => 'tenant_owner', 'id' => (string) $request->user()?->id]);
            $fatura->refresh();

            return response()->json($resultado + [
                'invoice' => $this->fatura($fatura) + ['history' => SaasInvoicePaymentService::historico($fatura)],
            ]);
        });
    }

    /* ------------------------------------------------------------------ */

    private function faturaDoTenant(Tenant $tenant, string $id): SaasInvoice
    {
        // Escopo explícito por tenant: fatura de outra barbearia = 404.
        return SaasInvoice::where('tenant_id', $tenant->id)->visivelAoDono()->whereKey($id)->with('subscription:id,saas_plan_id')->firstOrFail();
    }

    private function executar(callable $acao): JsonResponse
    {
        try {
            return $acao();
        } catch (SaasBillingActionException $e) {
            return response()->json(array_filter([
                'message' => $e->getMessage(),
                'code' => $e->reason,
            ]), $e->status);
        }
    }

    /** @return array<string, mixed> */
    private function fatura(SaasInvoice $i): array
    {
        return [
            'id' => $i->id,
            'amount' => $i->amount,
            'status' => $i->status->value,
            'dueAt' => $i->due_at?->toIso8601String(),
            'paidAt' => $i->paid_at?->toIso8601String(),
            'cancelledAt' => $i->cancelled_at?->toIso8601String(),
            'expiredAt' => $i->expired_at?->toIso8601String(),
            'refundedAt' => $i->refunded_at?->toIso8601String(),
            'periodStart' => $i->period_start?->toDateString(),
            'periodEnd' => $i->period_end?->toDateString(),
            'invoiceUrl' => $i->invoice_url,
            'bankSlipUrl' => $i->bank_slip_url,
            'createdAt' => $i->created_at?->toIso8601String(),
            // 'extra' = cobrança avulsa da AW Code (não é mensalidade).
            'purpose' => $i->purpose ?? SaasInvoice::PURPOSE_SUBSCRIPTION,
            'description' => $i->description,
            // Emitida × disponível agora × efetivamente paga — nunca deduzidas da
            // preferência atual nem da escolha na tela.
        ] + SaasInvoicePresenter::formas($i);
    }

    /** @return array<string, mixed> */
    private function formaPagamento(?SaasBillingProfile $perfil): array
    {
        return [
            'preferred' => ($perfil?->billing_type ?? SaasBillingType::Pix)->value,
            'card' => $perfil?->temCartao() ? ['brand' => $perfil->card_brand, 'last4' => $perfil->card_last4] : null,
            'authorizedAt' => $perfil?->temCartao() ? $perfil->card_authorized_at?->toIso8601String() : null,
        ];
    }

    /** @return array<string, mixed> */
    private function dadosCobranca(Tenant $tenant, ?SaasBillingProfile $perfil): array
    {
        return [
            'complete' => (bool) $perfil?->dadosDeCobrancaCompletos(),
            'name' => $perfil?->billing_name,
            'email' => $perfil?->billing_email,
            'document' => CpfCnpj::mascarar($perfil?->billing_cpf_cnpj), // mascarado
            'hasDocument' => filled($perfil?->billing_cpf_cnpj) || filled($tenant->cnpj),
            'postalCode' => $perfil?->billing_postal_code,
            'addressNumber' => $perfil?->billing_address_number,
            'phone' => $perfil?->billing_phone,
        ];
    }

    private function problemaConfiguracao(?string $erro): string
    {
        if ($erro === null) {
            return 'pending';
        }

        return $erro === 'missing_billing_data' ? 'missing_billing_data' : 'provider_error';
    }
}
