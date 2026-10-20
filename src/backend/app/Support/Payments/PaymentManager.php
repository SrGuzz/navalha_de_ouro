<?php

namespace App\Support\Payments;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Events\PaymentCreated;
use App\Jobs\ExpirePixPayment;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\CustomerCard;
use App\Models\CustomerPaymentProfile;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Payments\Contracts\PaymentProvider;
use App\Support\Payments\Providers\AsaasPaymentProvider;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Ponto ÚNICO de decisão de conta/provider para pagamentos:
 *
 *   PaymentManager::for($tenant)->createPixPayment($agendamento);
 *
 * O resto do sistema não sabe qual provider é usado nem qual conta do tenant.
 * Reutiliza o customer do provider (CustomerPaymentProfile) em vez de recriá-lo a
 * cada cobrança. Tudo roda sob o contexto do tenant (isolamento).
 */
class PaymentManager
{
    public function __construct(private readonly Tenant $tenant) {}

    public static function for(Tenant $tenant): self
    {
        return new self($tenant);
    }

    public function createPixPayment(Agendamento $agendamento, ?int $baseCentsOverride = null): Payment
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($agendamento, $baseCentsOverride) {
            $conta = $this->contaAtiva();
            $creds = $this->credenciais($conta); // credencial ausente → falha explícita (propaga)

            $cliente = $agendamento->cliente_id ? Cliente::find($agendamento->cliente_id) : null;
            if (! $cliente) {
                throw new \InvalidArgumentException('Cobrança online exige um cliente vinculado ao agendamento.');
            }

            // O Asaas exige CPF/CNPJ do pagador para cobrança PIX. Sem CPF a
            // cobrança seria recusada — falha cedo com erro acionável (o
            // controller devolve 422 pedindo para completar o cadastro).
            if (! filled($cliente->cpf)) {
                throw new PaymentNeedsDocumentException('Cliente sem CPF: informe o CPF para pagar com PIX.');
            }

            $policy = $this->tenant->paymentPolicy();
            $valorCents = $policy->chargeableCents($baseCentsOverride ?? $this->precoBaseCents($agendamento));
            if ($valorCents <= 0) {
                throw new \InvalidArgumentException('Valor de cobrança inválido (base 0).');
            }
            $valor = number_format($valorCents / 100, 2, '.', '');

            // Payment + estado de reserva do agendamento numa transação.
            $payment = DB::transaction(function () use ($agendamento, $conta, $valor, $policy) {
                $agendamento = Agendamento::whereKey($agendamento->id)->lockForUpdate()->firstOrFail();
                app(PaymentRefundService::class)->assertMutable($agendamento);
                $payment = Payment::create([
                    'agendamento_id' => $agendamento->id,
                    'cliente_id' => $agendamento->cliente_id,
                    'payment_account_id' => $conta->id,
                    'provider' => $conta->provider,
                    'amount' => $valor,
                    'platform_fee' => '0.00',
                    'net_amount' => $valor, // split ainda não implementado → net = amount
                    'method' => PaymentMethod::Pix,
                    'status' => PaymentStatus::Pending,
                    'expires_at' => now()->addMinutes($policy->expirationMinutes),
                ]);

                if (in_array($agendamento->status, ['agendado'], true)) {
                    $agendamento->update(['status' => 'aguardando_pagamento']);
                }

                return $payment;
            });

            try {
                $customerId = $this->resolverProviderCustomer($conta, $creds, $cliente);
                $resultado = $this->cobrar($conta, $creds, $agendamento, $payment, $valorCents, $customerId);

                // Customer remoto inexistente/inválido → recria uma vez e tenta de novo.
                if (! $resultado->success && $this->customerInvalido($resultado)) {
                    $customerId = $this->recriarProviderCustomer($conta, $creds, $cliente);
                    $resultado = $this->cobrar($conta, $creds, $agendamento, $payment, $valorCents, $customerId);
                }

                // Customer remoto sem CPF/CNPJ (criado antes de coletarmos o CPF):
                // atualiza o documento no provider e cobra de novo. Auto-corrige
                // contas antigas sem precisar recriar o customer.
                if (! $resultado->success && $this->documentoNecessario($resultado)) {
                    $this->provider($conta->provider)->updateCustomer($creds, $customerId, $this->customerVO($cliente));
                    $resultado = $this->cobrar($conta, $creds, $agendamento, $payment, $valorCents, $customerId);
                }
            } catch (\Throwable $e) {
                // Falha do provider (criar customer/cobrança). Registra o essencial
                // para diagnóstico — sem a api_key (que vive só no header).
                Log::warning('Cobrança PIX falhou (exceção do provider)', [
                    'tenant_id' => $this->tenant->id,
                    'agendamento_id' => $agendamento->id,
                    'exception' => $e::class,
                    'message' => $e->getMessage(),
                ]);

                return $this->falharELiberarReserva($payment, $agendamento);
            }

            if (! $resultado->success) {
                // Erro de negócio do provider (ex.: CPF inválido, PIX não
                // habilitado). Logar código+mensagem torna a falha diagnosticável
                // em vez de virar um 502 opaco.
                Log::warning('Cobrança PIX recusada pelo provider', [
                    'tenant_id' => $this->tenant->id,
                    'agendamento_id' => $agendamento->id,
                    'code' => $resultado->errorCode,
                    'message' => $resultado->errorMessage,
                ]);
                // Se a cobrança remota chegou a ser criada, mas o QR falhou,
                // cancela-a antes de liberar o horário. A operação é best effort;
                // o id fica persistido para auditoria/reconciliação.
                if ($resultado->providerPaymentId) {
                    $payment->update(['provider_payment_id' => $resultado->providerPaymentId]);
                    $cancelamento = $this->provider($conta->provider)->cancelPayment($creds, $resultado->providerPaymentId);
                    if (! $cancelamento->success) {
                        Log::warning('Não foi possível cancelar cobrança PIX sem QR', [
                            'tenant_id' => $this->tenant->id,
                            'agendamento_id' => $agendamento->id,
                            'provider_payment_id' => $resultado->providerPaymentId,
                            'code' => $cancelamento->errorCode,
                            'message' => $cancelamento->errorMessage,
                        ]);
                    }
                }

                return $this->falharELiberarReserva($payment, $agendamento);
            }

            $payment->update(array_filter([
                'provider_payment_id' => $resultado->providerPaymentId,
                'pix_payload' => $resultado->pixPayload,
                'pix_qr_code' => $resultado->pixEncodedImage,
                'expires_at' => $this->prazoDaReserva($payment->expires_at, $resultado->expiresAt),
            ], fn ($v) => $v !== null));

            PaymentCreated::dispatch($this->tenant->id, $payment->id);

            $payment = $payment->fresh();
            // No fim do prazo, sem pagamento: cancela a cobrança e libera o horário.
            if ($payment->expires_at) {
                ExpirePixPayment::dispatch($this->tenant->id, $payment->id)->delay($payment->expires_at)->afterCommit();
            }

            return $payment;
        });
    }

    /**
     * Cobrança À VISTA no cartão (sem parcelamento) com um cartão salvo do
     * cliente. O Asaas autoriza na hora: CONFIRMED já confirma o agendamento
     * (mesma regra única do webhook, via PaymentStatusSynchronizer). Recusa ou
     * falha liberam o horário e lançam PaymentDeclinedException com o motivo.
     */
    public function createCardPayment(Agendamento $agendamento, CustomerCard $card, string $remoteIp): Payment
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($agendamento, $card, $remoteIp) {
            $conta = PaymentAccount::find($card->payment_account_id);
            if (! $conta || $conta->status !== 'active' || ! $conta->credit_card_enabled) {
                throw new PaymentNotConfiguredException('O recebimento por cartão não está habilitado para esta barbearia.');
            }
            $creds = $this->credenciais($conta);

            $cliente = $agendamento->cliente_id ? Cliente::find($agendamento->cliente_id) : null;
            if (! $cliente || $card->cliente_id !== $cliente->id) {
                throw new \InvalidArgumentException('Cartão não pertence ao cliente do agendamento.');
            }
            if (! filled($cliente->cpf)) {
                throw new PaymentNeedsDocumentException('Cliente sem CPF: informe o CPF para pagar com cartão.');
            }

            $policy = $this->tenant->paymentPolicy();
            $valorCents = $policy->chargeableCents($this->precoBaseCents($agendamento));
            if ($valorCents <= 0) {
                throw new \InvalidArgumentException('Valor de cobrança inválido (base 0).');
            }
            $valor = number_format($valorCents / 100, 2, '.', '');

            $payment = DB::transaction(function () use ($agendamento, $conta, $valor, $policy) {
                $agendamento = Agendamento::whereKey($agendamento->id)->lockForUpdate()->firstOrFail();
                app(PaymentRefundService::class)->assertMutable($agendamento);
                $payment = Payment::create([
                    'agendamento_id' => $agendamento->id,
                    'cliente_id' => $agendamento->cliente_id,
                    'payment_account_id' => $conta->id,
                    'provider' => $conta->provider,
                    'amount' => $valor,
                    'platform_fee' => '0.00',
                    'net_amount' => $valor,
                    'method' => PaymentMethod::CreditCard,
                    'status' => PaymentStatus::Pending,
                    'expires_at' => now()->addMinutes($policy->expirationMinutes),
                ]);

                if (in_array($agendamento->status, ['agendado'], true)) {
                    $agendamento->update(['status' => 'aguardando_pagamento']);
                }

                return $payment;
            });

            try {
                $customerId = $this->resolverProviderCustomer($conta, $creds, $cliente);
                $resultado = $this->provider($conta->provider)->createCardPayment(
                    $creds,
                    $this->request($agendamento, $payment, $valorCents, $customerId, PaymentMethod::CreditCard),
                    (string) $card->provider_token,
                    $remoteIp,
                );
            } catch (\Throwable $e) {
                Log::warning('Cobrança no cartão falhou (exceção do provider)', [
                    'tenant_id' => $this->tenant->id,
                    'agendamento_id' => $agendamento->id,
                    'exception' => $e::class,
                    'message' => $e->getMessage(),
                ]);
                $this->falharELiberarReserva($payment, $agendamento);

                throw new PaymentDeclinedException('Não foi possível processar o pagamento no cartão agora. Tente novamente.');
            }

            if (! $resultado->success) {
                Log::warning('Cobrança no cartão recusada pelo provider', [
                    'tenant_id' => $this->tenant->id,
                    'agendamento_id' => $agendamento->id,
                    'code' => $resultado->errorCode,
                    'message' => $resultado->errorMessage,
                ]);
                $this->falharELiberarReserva($payment, $agendamento);

                throw new PaymentDeclinedException(
                    'Pagamento recusado'.($resultado->errorMessage ? ': '.$resultado->errorMessage : '.').' Tente outro cartão.'
                );
            }

            $payment->update(['provider_payment_id' => $resultado->providerPaymentId]);

            // Autorizado na hora → confirma pelo mesmo caminho do webhook (o
            // webhook posterior do mesmo pagamento vira no-op idempotente). Em
            // análise de risco fica pendente e o webhook confirma depois.
            if (in_array($resultado->providerStatus, ['CONFIRMED', 'RECEIVED'], true)) {
                app(PaymentStatusSynchronizer::class)->sync($payment->id, PaymentStatus::Paid);
            }

            return $payment->fresh();
        });
    }

    /**
     * Estorno integral de um pagamento online — PIX ou cartão (cancelamento do agendamento).
     * Apenas envia o pedido: aceite não comprova devolução. O serviço de
     * estorno persiste a intenção antes desta chamada e confirma os fatos depois.
     */
    public function submitRefund(Payment $payment): PaymentResult
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($payment) {
            $conta = PaymentAccount::whereKey($payment->payment_account_id)->firstOrFail();

            return $this->provider($payment->provider)->refundPayment($this->credenciais($conta), (string) $payment->provider_payment_id);
        });
    }

    /** Cancellation effects consume an already committed provider acceptance; never POST here. */
    public function refundPayment(Payment $payment): bool
    {
        $operation = $payment->refundOperation;

        return $operation && ($operation->accepted_at !== null || $operation->status === 'completed') && $operation->status !== 'failed';
    }

    /** Cobrança online ainda pendente (PIX não pago / cartão em análise): cancela no provider (best effort) para não ser paga depois. */
    public function cancelPendingPayment(Payment $payment): void
    {
        app(CurrentTenant::class)->run($this->tenant, function () use ($payment) {
            if ($payment->provider_payment_id) {
                $resultado = $this->cancelarNoProvider($payment);
                if (! $resultado->success) {
                    Log::warning('Não foi possível cancelar cobrança pendente no provider', [
                        'tenant_id' => $this->tenant->id,
                        'payment_id' => $payment->id,
                        'code' => $resultado->errorCode,
                    ]);
                }
            }
            $payment->update(['status' => PaymentStatus::Cancelled, 'cancelled_at' => now()]);
        });
    }

    /**
     * Cancela a cobrança no provider (o QR/link deixa de valer) sem mexer no
     * status local — quem aplica a transição é o chamador. O provider recusa
     * cancelar uma cobrança já paga.
     */
    public function cancelarNoProvider(Payment $payment): PaymentResult
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($payment) {
            $conta = ($payment->payment_account_id ? PaymentAccount::find($payment->payment_account_id) : null) ?? $this->contaAtiva();

            return $this->provider($payment->provider)->cancelPayment($this->credenciais($conta), (string) $payment->provider_payment_id);
        });
    }

    /**
     * Consulta o status do pagamento no provider (usado pela reconciliação). Não
     * aplica nenhuma transição — só reporta o resultado do provider.
     */
    public function providerStatus(Payment $payment): PaymentResult
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($payment) {
            $conta = ($payment->payment_account_id ? PaymentAccount::find($payment->payment_account_id) : null) ?? $this->contaAtiva();

            return $this->provider($payment->provider)->findPayment(
                $this->credenciais($conta),
                (string) $payment->provider_payment_id,
            );
        });
    }

    /* ------------------------------------------------------------------ */

    /** Falha ao iniciar o PIX não pode deixar o horário preso sem meio de pagar. */
    /**
     * Prazo da cobrança PIX (o contador que o cliente vê): o da política da
     * barbearia. O QR do Asaas costuma valer meses; só conta se acabar antes.
     */
    private function prazoDaReserva(?Carbon $politica, ?string $validadeDoQr): ?Carbon
    {
        $qr = filled($validadeDoQr) ? Carbon::parse($validadeDoQr) : null;
        if ($politica === null || ($qr !== null && $qr->lt($politica))) {
            return $qr ?? $politica;
        }

        return $politica;
    }

    private function falharELiberarReserva(Payment $payment, Agendamento $agendamento): Payment
    {
        DB::transaction(function () use ($payment, $agendamento) {
            $agendamento = Agendamento::whereKey($agendamento->id)->lockForUpdate()->firstOrFail();
            $payment = Payment::whereKey($payment->id)->lockForUpdate()->firstOrFail();
            $payment->update(['status' => PaymentStatus::Failed]);

            if ($agendamento->fresh()?->status === 'aguardando_pagamento') {
                $agendamento->update(['status' => 'cancelado']);
            }
        });

        return $payment->fresh();
    }

    private function cobrar(PaymentAccount $conta, PaymentCredentials $creds, Agendamento $agendamento, Payment $payment, int $valorCents, string $customerId): PaymentResult
    {
        return $this->provider($conta->provider)->createPixPayment(
            $creds,
            $this->request($agendamento, $payment, $valorCents, $customerId),
        );
    }

    /** Reutiliza o customer do provider; cria e persiste o vínculo só se faltar. */
    private function resolverProviderCustomer(PaymentAccount $conta, PaymentCredentials $creds, Cliente $cliente): string
    {
        $profile = $this->buscarProfile($conta, $cliente);
        if ($profile) {
            return $profile->provider_customer_id; // reutiliza — não cria de novo
        }

        $resultado = $this->provider($conta->provider)->createCustomer($creds, $this->customerVO($cliente));
        if (! $resultado->success || ! $resultado->providerPaymentId) {
            throw new \RuntimeException('Falha ao criar customer no provider: '.($resultado->errorCode ?? 'desconhecido'));
        }

        return $this->persistirProfile($conta, $cliente, $resultado->providerPaymentId);
    }

    /** Descarta o vínculo antigo e recria (customer remoto sumiu/ inválido). */
    private function recriarProviderCustomer(PaymentAccount $conta, PaymentCredentials $creds, Cliente $cliente): string
    {
        $this->buscarProfile($conta, $cliente)?->delete();

        return $this->resolverProviderCustomer($conta, $creds, $cliente);
    }

    private function persistirProfile(PaymentAccount $conta, Cliente $cliente, string $providerCustomerId): string
    {
        try {
            return CustomerPaymentProfile::create([
                'cliente_id' => $cliente->id,
                'payment_account_id' => $conta->id,
                'provider' => $conta->provider,
                'provider_customer_id' => $providerCustomerId,
            ])->provider_customer_id;
        } catch (QueryException $e) {
            // Corrida: outro processo persistiu primeiro (UNIQUE) → reutiliza o vencedor.
            return $this->buscarProfile($conta, $cliente)?->provider_customer_id ?? $providerCustomerId;
        }
    }

    private function buscarProfile(PaymentAccount $conta, Cliente $cliente): ?CustomerPaymentProfile
    {
        return CustomerPaymentProfile::where('cliente_id', $cliente->id)
            ->where('payment_account_id', $conta->id)
            ->where('provider', $conta->provider)
            ->first(); // escopado ao tenant
    }

    private function customerInvalido(PaymentResult $resultado): bool
    {
        $texto = strtolower(($resultado->errorCode ?? '').' '.($resultado->errorMessage ?? ''));

        return str_contains($texto, 'customer');
    }

    /** O provider recusou por faltar/estar inválido o documento (CPF/CNPJ). */
    private function documentoNecessario(PaymentResult $resultado): bool
    {
        $texto = strtolower(($resultado->errorCode ?? '').' '.($resultado->errorMessage ?? ''));

        return str_contains($texto, 'cpf') || str_contains($texto, 'cnpj') || str_contains($texto, 'documento');
    }

    private function customerVO(Cliente $cliente): PaymentCustomer
    {
        return new PaymentCustomer(
            name: (string) $cliente->nome,
            email: $cliente->email,
            phone: $cliente->telefone,
            cpfCnpj: $cliente->cpf, // Asaas exige CPF/CNPJ para cobrar via PIX
            externalReference: $cliente->id,
        );
    }

    /** Conta de recebimento ativa do tenant (escopada). Sem conta → erro operacional. */
    private function contaAtiva(): PaymentAccount
    {
        $conta = PaymentAccount::where('status', 'active')->first(); // escopado ao tenant

        if (! $conta) {
            throw new PaymentNotConfiguredException(
                'Nenhuma conta de recebimento (payment_accounts) ativa para este tenant.'
            );
        }

        return $conta;
    }

    private function credenciais(PaymentAccount $conta): PaymentCredentials
    {
        // Chave do tenant (cifrada) ou fallback de plataforma (subconta/split futuro).
        $apiKey = $conta->access_token ?: config('payments.asaas.api_key');
        if (empty($apiKey)) {
            throw new PaymentNotConfiguredException('Conta de recebimento sem credencial (ASAAS_API_KEY / token do tenant).');
        }

        return PaymentCredentials::asaas($apiKey, $conta->provider_account_id);
    }

    /** Registro central de providers — único lugar que "conhece" cada provider. */
    private function provider(string $nome): PaymentProvider
    {
        return match ($nome) {
            'asaas' => app(AsaasPaymentProvider::class),
            default => throw new \InvalidArgumentException("Provider de pagamento não suportado: {$nome}"),
        };
    }

    private function request(Agendamento $agendamento, Payment $payment, int $valorCents, string $customerId, PaymentMethod $metodo = PaymentMethod::Pix): PaymentRequest
    {
        $cliente = $agendamento->cliente_id ? Cliente::find($agendamento->cliente_id) : null;

        return new PaymentRequest(
            method: $metodo,
            amountCents: $valorCents,
            description: trim("{$this->tenant->nome} — ".(string) $agendamento->servico_nome),
            dueDate: now($this->tenant->timezone ?: config('tenant.timezone'))->toDateString(),
            customer: $this->customerVO($cliente ?? new Cliente(['nome' => (string) ($agendamento->cliente_nome ?? 'Cliente')])),
            externalReference: $payment->id,
            providerCustomerId: $customerId,
        );
    }

    private function precoBaseCents(Agendamento $agendamento): int
    {
        if (! $agendamento->servico_id) {
            return 0;
        }

        // Pelo plano, só a diferença (extras que o plano não cobriu). Senão,
        // inclui os serviços adicionais do mesmo horário (corte + barba).
        return $agendamento->diferencaDoPlanoCents() ?? $agendamento->valorServicosCents();
    }
}
