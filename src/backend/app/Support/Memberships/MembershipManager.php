<?php

namespace App\Support\Memberships;

use App\Events\MembershipPlanChanged;
use App\Events\MembershipStarted;
use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\CustomerCard;
use App\Models\CustomerPaymentProfile;
use App\Models\PaymentAccount;
use App\Models\Plano;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Payments\PaymentCredentials;
use App\Support\Payments\PaymentCustomer;
use App\Support\Payments\PaymentNotConfiguredException;
use App\Support\Payments\Providers\AsaasPaymentProvider;
use App\Support\Rede\PlanoEmRede;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/** Recorrência dos planos vendidos pela barbearia aos seus clientes. */
class MembershipManager
{
    public function __construct(private readonly Tenant $tenant) {}

    public static function for(Tenant $tenant): self
    {
        return new self($tenant);
    }

    /**
     * A barbearia vende planos de assinatura pelo app? O plano da plataforma
     * precisa incluir pagamento online e a conta de recebimento precisa aceitar
     * cartão (a recorrência é no cartão). Quem já assina não depende disto.
     */
    public static function vendaAberta(Tenant $tenant): bool
    {
        return self::motivoVendaFechada($tenant) === null;
    }

    /**
     * Por que os planos não aparecem para os clientes (para o aviso do dono):
     * `plan` = o plano da plataforma não inclui pagamento online; `no_account` =
     * sem conta de recebimento conectada; `no_card` = a conta não aceita cartão.
     * null = venda aberta.
     */
    public static function motivoVendaFechada(Tenant $tenant): ?string
    {
        if (! $tenant->hasFeature('online_payments')) {
            return 'plan';
        }

        $conta = app(CurrentTenant::class)->run($tenant, fn () => PaymentAccount::where('status', 'active')->first());
        if ($conta === null) {
            return 'no_account';
        }

        return $conta->credit_card_enabled ? null : 'no_card';
    }

    /**
     * Trava de contratação do cliente nesta barbearia. Resgatar código de plano
     * de rede usa a MESMA trava (PlanoEmRede): nenhum dos dois passa entre a
     * checagem e a gravação do outro.
     */
    public static function chaveDaTrava(Tenant $tenant, Cliente $cliente): string
    {
        return "membership:subscribe:{$tenant->id}:{$cliente->id}";
    }

    /** @param array<string, mixed>|null $cardData */
    public function subscribe(
        Cliente $cliente,
        Plano $plano,
        ?array $cardData,
        string $remoteIp,
        ?CustomerCard $savedCard = null,
    ): Assinatura {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($cliente, $plano, $cardData, $remoteIp, $savedCard) {
            return Cache::lock(self::chaveDaTrava($this->tenant, $cliente), 75)->block(10, function () use ($cliente, $plano, $cardData, $remoteIp, $savedCard) {
                if ($savedCard !== null && $savedCard->cliente_id !== $cliente->id) {
                    throw new MembershipBillingException('Cartão inválido.');
                }
                $benefitVersionId = app(MembershipBenefitVersions::class)->currentId($plano);
                [$intentToken, $recovering, $benefitVersionId] = $this->iniciarIntencao($cliente, $plano, $benefitVersionId);
                $remoteMutationStarted = false;
                try {

                    $existing = Assinatura::where('cliente_id', $cliente->id)
                        ->whereIn('status', ['ativo', 'inadimplente'])
                        ->with(['card.account', 'plano'])
                        ->latest()
                        ->first();

                    if ($existing?->provider_subscription_id) {
                        if ($existing->plano_id !== $plano->id) {
                            if ($recovering) {
                                throw new MembershipBillingException('A troca anterior precisa ser conferida com o provedor antes de uma nova tentativa. Nenhuma nova cobrança foi solicitada.');
                            }

                            return $this->changeExistingPlan(
                                $cliente,
                                $existing,
                                $plano,
                                $cardData,
                                $remoteIp,
                                $savedCard,
                                $intentToken,
                                $remoteMutationStarted,
                                $benefitVersionId,
                            );
                        }

                        DB::transaction(function () use ($cliente, $existing, $intentToken) {
                            $this->revalidarExclusividade($cliente, $existing, $intentToken);
                            $this->limparIntencao($cliente, $intentToken);
                        });

                        return $existing->load('card'); // retry idempotente
                    }

                    $card = $recovering
                        ? CustomerCard::where('cliente_id', $cliente->id)->find($cliente->fresh()->membership_intent_card_id)
                        : $savedCard;
                    $account = $card?->account ?? $this->activeAccount();
                    $creds = $this->credentials($account);
                    $externalReference = "membership:{$this->tenant->id}:{$cliente->id}";
                    $provider = app(AsaasMembershipProvider::class);

                    // Recupera uma criação remota cujo retorno tenha se perdido.
                    $remote = $provider->findActiveSubscription($creds, $externalReference);
                    if ($remote !== null) {
                        // Já existe uma cobrança remota, mesmo quando esta
                        // chamada só a encontrou: falha local não libera intenção.
                        $remoteMutationStarted = true;
                    }
                    if ($remote === null) {
                        if ($recovering) {
                            throw new MembershipBillingException('A contratação anterior ainda não pôde ser confirmada. Tente novamente para consultar o resultado; nenhuma nova cobrança foi solicitada.');
                        }
                        $customerId = $this->providerCustomer($account, $creds, $cliente);
                        if ($card === null) {
                            if ($cardData === null) {
                                throw new MembershipBillingException('Escolha um cartão salvo ou informe um novo cartão.');
                            }
                            $card = $this->tokenizeAndSaveCard($account, $creds, $cliente, $customerId, $cardData, $remoteIp);
                        }
                        try {
                            $this->confirmarIntencao($cliente, $intentToken);
                            Cliente::whereKey($cliente->id)->where('membership_intent_token', $intentToken)
                                ->update(['membership_intent_card_id' => $card->id]);
                            $remoteMutationStarted = true;
                            $remote = $provider->createSubscription(
                                $creds,
                                $customerId,
                                (string) $card->provider_token,
                                (int) round(((float) $plano->preco_mensal) * 100),
                                $this->cycle($plano->ciclo),
                                now($this->tenant->timezone ?: config('tenant.timezone'))->toDateString(),
                                "{$this->tenant->nome} — {$plano->nome}",
                                $externalReference,
                                $remoteIp,
                            );
                        } catch (\Throwable $e) {
                            if ($e instanceof MembershipProviderRejectedException) {
                                if ($savedCard === null) {
                                    $card->delete();
                                }
                                $remoteMutationStarted = false;
                            }
                            // Resultado incerto: conserva a intenção e o cartão para
                            // reconciliação. Timeout não significa ausência de cobrança.
                            throw $e;
                        }
                    }

                    $providerId = (string) data_get($remote, 'id');
                    if ($providerId === '') {
                        throw new MembershipBillingException('O provedor não retornou o identificador da assinatura.');
                    }
                    $nextDueDate = (string) data_get($remote, 'nextDueDate', now()->toDateString());

                    $subscription = DB::transaction(function () use ($existing, $cliente, $plano, $card, $providerId, $nextDueDate, $intentToken, $benefitVersionId) {
                        $this->revalidarExclusividade($cliente, $existing, $intentToken);
                        $subscription = $existing ?? new Assinatura(['id' => (string) Str::ulid()]);
                        $subscription->fill([
                            'cliente_id' => $cliente->id,
                            'plano_id' => $plano->id,
                            'benefit_version_id' => $benefitVersionId,
                            'contracted_price' => $plano->preco_mensal,
                            'billing_cycle' => $plano->ciclo,
                            'status' => 'ativo',
                            'uso_ciclo_label' => '0/1 serviços',
                            'proxima_cobranca' => $nextDueDate,
                            'provider' => 'asaas',
                            'provider_subscription_id' => $providerId,
                            'customer_card_id' => $card?->id,
                            'next_due_date' => $nextDueDate,
                            'canceled_at' => null,
                        ])->save();
                        $cliente->update(['plano_id' => $plano->id]);
                        $this->limparIntencao($cliente, $intentToken);

                        return $subscription->fresh()->load('card');
                    });

                    // Após o commit: boas-vindas ao novo assinante.
                    $this->notificar(fn () => MembershipStarted::dispatch($this->tenant->id, $subscription->id));

                    return $subscription;
                } catch (\Throwable $error) {
                    // Só falhas anteriores à mutação remota são conclusivas.
                    // Crash/resultado incerto nunca são liberados por idade.
                    if (! $remoteMutationStarted && ! $recovering) {
                        $this->limparIntencao($cliente, $intentToken);
                    }
                    throw $error;
                }
            });
        });
    }

    /**
     * Troca o plano da recorrência já existente. A cobrança emitida não é
     * alterada; preço e ciclo passam a valer no próximo ciclo do Asaas.
     *
     * @param  array<string, mixed>|null  $cardData
     */
    private function changeExistingPlan(
        Cliente $cliente,
        Assinatura $subscription,
        Plano $plano,
        ?array $cardData,
        string $remoteIp,
        ?CustomerCard $savedCard,
        string $intentToken,
        bool &$remoteMutationStarted,
        ?int $benefitVersionId,
    ): Assinatura {
        if ($subscription->status === 'inadimplente') {
            throw new MembershipBillingException('Regularize a assinatura atual antes de trocar de plano.');
        }

        // Guardado antes da troca: depois dela a assinatura só aponta para o novo.
        $planoAnteriorNome = (string) $subscription->plano?->nome;
        $oldCard = $subscription->card;
        $account = $oldCard?->account ?? $savedCard?->account ?? $this->activeAccount();
        $creds = $this->credentials($account);
        $targetCard = $savedCard;
        $createdCard = null;

        if ($targetCard === null && $cardData !== null) {
            $customerId = $this->providerCustomer($account, $creds, $cliente);
            $targetCard = $this->tokenizeAndSaveCard($account, $creds, $cliente, $customerId, $cardData, $remoteIp);
            $createdCard = $targetCard;
        }
        $targetCard ??= $oldCard;

        if ($targetCard === null || $targetCard->payment_account_id !== $account->id) {
            $createdCard?->delete();
            throw new MembershipBillingException('Escolha um cartão válido para esta assinatura.');
        }

        $provider = app(AsaasMembershipProvider::class);
        $oldPrice = (int) round(((float) ($subscription->contracted_price ?? $subscription->plano?->preco_mensal ?? 0)) * 100);
        $oldCycle = (string) ($subscription->billing_cycle ?: $subscription->plano?->ciclo ?: 'mensal');
        $cardChanged = $oldCard?->id !== $targetCard->id;

        try {
            $this->confirmarIntencao($cliente, $intentToken);
            $remoteMutationStarted = true;
            $provider->updateSubscriptionTerms(
                $creds,
                (string) $subscription->provider_subscription_id,
                (int) round(((float) $plano->preco_mensal) * 100),
                $this->cycle($plano->ciclo),
            );

            if ($cardChanged) {
                $provider->updateSubscriptionCard(
                    $creds,
                    (string) $subscription->provider_subscription_id,
                    (string) $targetCard->provider_token,
                    $remoteIp,
                );
            }

            DB::transaction(function () use ($cliente, $subscription, $plano, $targetCard, $intentToken, $benefitVersionId) {
                $this->revalidarExclusividade($cliente, $subscription, $intentToken);
                $subscription->update([
                    'plano_id' => $plano->id,
                    'benefit_version_id' => $benefitVersionId,
                    'contracted_price' => $plano->preco_mensal,
                    'billing_cycle' => $plano->ciclo,
                    'customer_card_id' => $targetCard->id,
                ]);
                $cliente->update(['plano_id' => $plano->id]);
                $this->limparIntencao($cliente, $intentToken);
            });
        } catch (\Throwable $error) {
            // Recuperação nunca muta o provedor: compensar o que este request
            // alterou não depende do token. Limpeza e cartão dependem dele.
            $compensated = $this->rollbackCustomerPlanChange(
                $provider,
                $creds,
                $subscription,
                $oldPrice,
                $oldCycle,
                $oldCard,
                $cardChanged,
                $remoteIp,
            );
            if ($compensated) {
                DB::transaction(function () use ($cliente, $intentToken, $createdCard) {
                    $locked = Cliente::whereKey($cliente->id)->lockForUpdate()->firstOrFail();
                    if ($locked->membership_intent_token === $intentToken) {
                        $createdCard?->delete();
                        $this->limparIntencao($cliente, $intentToken);
                    }
                });
            }

            if ($error instanceof MembershipBillingException) {
                throw $error;
            }
            throw new MembershipBillingException('Não foi possível concluir a troca de plano.');
        }

        // Só chega aqui com provider e banco atualizados (troca revertida não avisa).
        $this->notificar(fn () => MembershipPlanChanged::dispatch($this->tenant->id, $subscription->id, $planoAnteriorNome));

        return $subscription->fresh()->load('card');
    }

    /**
     * Revalidação durável na transação que grava a contratação/troca: trava a
     * assinatura existente e a linha do cliente (ordem assinatura → cliente →
     * vínculos). A intenção pré-HTTP impede novos resgates mesmo se o cache
     * expirar. Nunca revoga um vínculo confirmado silenciosamente.
     */
    private function revalidarExclusividade(Cliente $cliente, ?Assinatura $existing, string $intentToken): void
    {
        if ($existing?->exists) {
            Assinatura::whereKey($existing->id)->lockForUpdate()->first();
        }
        Cliente::whereKey($cliente->id)->lockForUpdate()->first();
        $this->confirmarIntencao($cliente, $intentToken);
        app(PlanoEmRede::class)->recusarSeVinculado($cliente);
    }

    /**
     * Tx curta antes de qualquer HTTP. Retry toma ownership novo, mas só pode
     * consultar a recorrência pela referência estável; não repete criação.
     * Uma intenção abandonada sem resultado remoto permanece bloqueada para
     * conferência: ausência numa consulta não prova que o request antigo acabou.
     *
     * @return array{string, bool, int|null}
     */
    private function iniciarIntencao(Cliente $cliente, Plano $plano, ?int $benefitVersionId): array
    {
        return DB::transaction(function () use ($cliente, $plano, $benefitVersionId) {
            $locked = Cliente::whereKey($cliente->id)->lockForUpdate()->firstOrFail();
            app(PlanoEmRede::class)->recusarSeVinculado($locked);
            $recovering = $locked->membership_intent_token !== null;
            if ($recovering && $locked->membership_intent_plano_id !== $plano->id) {
                throw new MembershipBillingException('Conclua a contratação anterior antes de escolher outro plano.');
            }
            // Uma troca em voo continua dona de seu token. Retry só informa o
            // estado pendente; não invalida a finalização/compensação original.
            if ($recovering && Assinatura::where('cliente_id', $cliente->id)
                ->whereIn('status', ['ativo', 'inadimplente'])->whereNotNull('provider_subscription_id')
                ->where('plano_id', '!=', $plano->id)->exists()) {
                throw new MembershipBillingException('A troca anterior ainda está em andamento ou precisa ser conferida com o provedor. Nenhuma nova cobrança foi solicitada.');
            }
            $token = Str::random(64);
            $benefitVersionId = $recovering ? $locked->membership_intent_benefit_version_id : $benefitVersionId;
            $locked->forceFill([
                'membership_intent_token' => $token,
                'membership_intent_plano_id' => $plano->id,
                'membership_intent_benefit_version_id' => $benefitVersionId,
                'membership_intent_started_at' => $locked->membership_intent_started_at ?? now(),
            ])->save();

            return [$token, $recovering, $benefitVersionId];
        });
    }

    private function confirmarIntencao(Cliente $cliente, string $token): void
    {
        if (! Cliente::whereKey($cliente->id)->where('membership_intent_token', $token)->exists()) {
            throw new MembershipBillingException('Outra tentativa está recuperando esta contratação. Consulte novamente o resultado.');
        }
    }

    private function limparIntencao(Cliente $cliente, string $token): void
    {
        Cliente::whereKey($cliente->id)->where('membership_intent_token', $token)->update([
            'membership_intent_token' => null,
            'membership_intent_plano_id' => null,
            'membership_intent_benefit_version_id' => null,
            'membership_intent_card_id' => null,
            'membership_intent_started_at' => null,
        ]);
    }

    /**
     * Dispara a notificação da assinatura sem deixar falha de fila/e-mail virar
     * erro para o cliente — a contratação/troca já foi cobrada e gravada.
     */
    private function notificar(callable $disparo): void
    {
        try {
            $disparo();
        } catch (\Throwable $e) {
            Log::warning('Falha ao enfileirar e-mail da assinatura.', [
                'tenant_id' => $this->tenant->id,
                'error' => $e->getMessage(),
            ]);
        }
    }

    private function rollbackCustomerPlanChange(
        AsaasMembershipProvider $provider,
        PaymentCredentials $creds,
        Assinatura $subscription,
        int $oldPrice,
        string $oldCycle,
        ?CustomerCard $oldCard,
        bool $cardChanged,
        string $remoteIp,
    ): bool {
        try {
            $provider->updateSubscriptionTerms(
                $creds,
                (string) $subscription->provider_subscription_id,
                $oldPrice,
                $this->cycle($oldCycle),
            );
            if ($cardChanged && $oldCard === null) {
                return false; // não há cartão anterior para restaurar
            }
            if ($cardChanged && $oldCard !== null) {
                $provider->updateSubscriptionCard(
                    $creds,
                    (string) $subscription->provider_subscription_id,
                    (string) $oldCard->provider_token,
                    $remoteIp,
                );
            }

            return true;
        } catch (\Throwable $rollbackError) {
            Log::critical('Falha ao compensar troca de plano do cliente no Asaas.', [
                'tenant_id' => $this->tenant->id,
                'subscription_id' => $subscription->id,
                'provider_subscription_id' => $subscription->provider_subscription_id,
                'error' => $rollbackError->getMessage(),
            ]);

            return false;
        }
    }

    /** @param array<string, mixed> $cardData */
    public function addCard(Cliente $cliente, array $cardData, string $remoteIp): CustomerCard
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($cliente, $cardData, $remoteIp) {
            $account = $this->activeAccount();
            $creds = $this->credentials($account);
            $customerId = $this->providerCustomer($account, $creds, $cliente);

            return $this->tokenizeAndSaveCard($account, $creds, $cliente, $customerId, $cardData, $remoteIp);
        });
    }

    public function changeCard(Cliente $cliente, Assinatura $subscription, CustomerCard $card, string $remoteIp): Assinatura
    {
        $this->assertOwner($cliente, $subscription);
        if ($card->cliente_id !== $cliente->id || ! $subscription->provider_subscription_id) {
            throw new MembershipBillingException('Cartão ou assinatura inválidos.');
        }

        return app(CurrentTenant::class)->run($this->tenant, function () use ($subscription, $card, $remoteIp) {
            $account = PaymentAccount::find($card->payment_account_id) ?? $this->activeAccount();
            app(AsaasMembershipProvider::class)->updateSubscriptionCard(
                $this->credentials($account),
                $subscription->provider_subscription_id,
                $card->provider_token,
                $remoteIp,
            );

            DB::transaction(function () use ($subscription, $card) {
                CustomerCard::where('cliente_id', $card->cliente_id)->update(['is_default' => false]);
                $card->update(['is_default' => true]);
                $subscription->update(['customer_card_id' => $card->id]);
            });

            return $subscription->fresh()->load('card');
        });
    }

    public function makeDefault(Cliente $cliente, CustomerCard $card): CustomerCard
    {
        if ($card->cliente_id !== $cliente->id) {
            throw new MembershipBillingException('Cartão inválido.');
        }

        DB::transaction(function () use ($cliente, $card) {
            CustomerCard::where('cliente_id', $cliente->id)->update(['is_default' => false]);
            $card->update(['is_default' => true]);
        });

        return $card->fresh();
    }

    public function removeCard(Cliente $cliente, CustomerCard $card): void
    {
        if ($card->cliente_id !== $cliente->id) {
            throw new MembershipBillingException('Cartão inválido.');
        }
        if (Assinatura::where('customer_card_id', $card->id)->whereIn('status', ['ativo', 'inadimplente'])->exists()) {
            throw new MembershipBillingException('Troque o cartão da assinatura antes de remover este cartão.');
        }

        $card->delete();
    }

    public function cancel(Cliente $cliente, Assinatura $subscription): Assinatura
    {
        $this->assertOwner($cliente, $subscription);

        return app(CurrentTenant::class)->run($this->tenant, function () use ($cliente, $subscription) {
            if ($subscription->provider_subscription_id && $subscription->status !== 'cancelado') {
                $account = $subscription->card?->account ?? $this->activeAccount();
                app(AsaasMembershipProvider::class)->cancelSubscription(
                    $this->credentials($account),
                    $subscription->provider_subscription_id,
                );
            }

            DB::transaction(function () use ($cliente, $subscription) {
                // Mesma linha e ordem dos webhooks; relê o período pago depois
                // do HTTP sem sobrescrever uma âncora confirmada no intervalo.
                $subscription = Assinatura::whereKey($subscription->id)->lockForUpdate()->firstOrFail();
                $subscription->update(['status' => 'cancelado', 'canceled_at' => now()]);
                if ($cliente->plano_id === $subscription->plano_id) {
                    $cliente->update(['plano_id' => null]);
                }
            });
            // Depois do commit, horário a horário (na origem e nas unidades da
            // rede): não segura a assinatura enquanto trava agendamentos.
            app(MembershipEntitlementService::class)->liberarHorariosForaDoPeriodo($subscription->fresh());

            return $subscription->fresh()->load('card');
        });
    }

    /**
     * Atualiza preço/ciclo das recorrências vigentes antes de alterar o plano
     * local. Retorna os contratos remotos alterados para eventual compensação.
     *
     * @return array<int, array{subscription: Assinatura, account: PaymentAccount, price: float, cycle: string}>
     */
    public function updatePlanTerms(Plano $plan, float $newPrice, string $newCycle): array
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($plan, $newPrice, $newCycle) {
            $subscriptions = Assinatura::where('plano_id', $plan->id)
                ->whereIn('status', ['ativo', 'inadimplente'])
                ->with('card.account')
                ->get();
            $updated = [];

            try {
                foreach ($subscriptions as $subscription) {
                    if (! $subscription->provider_subscription_id) {
                        continue;
                    }

                    $account = $subscription->card?->account ?? $this->activeAccount();
                    app(AsaasMembershipProvider::class)->updateSubscriptionTerms(
                        $this->credentials($account),
                        $subscription->provider_subscription_id,
                        (int) round($newPrice * 100),
                        $this->cycle($newCycle),
                    );
                    $updated[] = [
                        'subscription' => $subscription,
                        'account' => $account,
                        'price' => (float) ($subscription->contracted_price ?? $plan->preco_mensal),
                        'cycle' => (string) ($subscription->billing_cycle ?: $plan->ciclo),
                    ];
                }
            } catch (\Throwable $e) {
                $this->rollbackPlanTerms($updated);
                throw $e;
            }

            return $updated;
        });
    }

    /** @param array<int, array{subscription: Assinatura, account: PaymentAccount, price: float, cycle: string}> $updated */
    public function rollbackPlanTerms(array $updated): void
    {
        foreach (array_reverse($updated) as $item) {
            try {
                app(AsaasMembershipProvider::class)->updateSubscriptionTerms(
                    $this->credentials($item['account']),
                    $item['subscription']->provider_subscription_id,
                    (int) round($item['price'] * 100),
                    $this->cycle($item['cycle']),
                );
            } catch (\Throwable $rollbackError) {
                Log::critical('Falha ao compensar atualização de assinatura no Asaas.', [
                    'tenant_id' => $this->tenant->id,
                    'subscription_id' => $item['subscription']->id,
                    'provider_subscription_id' => $item['subscription']->provider_subscription_id,
                    'error' => $rollbackError->getMessage(),
                ]);
            }
        }
    }

    /** @param array<string, mixed> $data */
    private function tokenizeAndSaveCard(
        PaymentAccount $account,
        PaymentCredentials $creds,
        Cliente $cliente,
        string $customerId,
        array $data,
        string $remoteIp,
    ): CustomerCard {
        $card = $data['card'];
        $holder = $data['holder'];
        $token = app(AsaasMembershipProvider::class)->tokenize($creds, $customerId, $card, $holder, $remoteIp);
        $digits = preg_replace('/\D/', '', (string) $card['number']);

        return DB::transaction(function () use ($account, $cliente, $card, $token, $digits) {
            $hasCards = CustomerCard::where('cliente_id', $cliente->id)->exists();

            return CustomerCard::create([
                'cliente_id' => $cliente->id,
                'payment_account_id' => $account->id,
                'provider' => $account->provider,
                'provider_token' => $token,
                'brand' => $this->brand($digits),
                'last_four' => substr($digits, -4),
                'expiry_month' => (int) $card['expiryMonth'],
                'expiry_year' => (int) $card['expiryYear'],
                'holder_name' => $card['holderName'],
                'is_default' => ! $hasCards,
            ]);
        });
    }

    private function providerCustomer(PaymentAccount $account, PaymentCredentials $creds, Cliente $cliente): string
    {
        $profile = CustomerPaymentProfile::where('cliente_id', $cliente->id)
            ->where('payment_account_id', $account->id)
            ->where('provider', $account->provider)
            ->first();
        if ($profile) {
            $result = app(AsaasPaymentProvider::class)->updateCustomer($creds, $profile->provider_customer_id, new PaymentCustomer(
                name: $cliente->nome,
                email: $cliente->email,
                phone: $cliente->telefone,
                cpfCnpj: $cliente->cpf,
                externalReference: $cliente->id,
            ));
            if (! $result->success) {
                throw new MembershipBillingException('Não foi possível atualizar o pagador no Asaas.');
            }

            return $profile->provider_customer_id;
        }

        $result = app(AsaasPaymentProvider::class)->createCustomer($creds, new PaymentCustomer(
            name: $cliente->nome,
            email: $cliente->email,
            phone: $cliente->telefone,
            cpfCnpj: $cliente->cpf,
            externalReference: $cliente->id,
        ));
        if (! $result->success || ! $result->providerPaymentId) {
            throw new MembershipBillingException('Não foi possível cadastrar o pagador no Asaas.');
        }

        return CustomerPaymentProfile::create([
            'cliente_id' => $cliente->id,
            'payment_account_id' => $account->id,
            'provider' => $account->provider,
            'provider_customer_id' => $result->providerPaymentId,
        ])->provider_customer_id;
    }

    /**
     * Recupera do Asaas as cobranças de uma assinatura e registra o histórico
     * (backfill do extrato). Só leitura no provider; não muda a assinatura.
     * Retorna quantas cobranças foram lidas.
     */
    public function sincronizarCobrancas(Assinatura $subscription): int
    {
        if (! $subscription->provider_subscription_id) {
            return 0;
        }

        $account = PaymentAccount::where('status', 'active')->first();
        if (! $account) {
            throw new PaymentNotConfiguredException('A barbearia não tem conta de recebimento ativa.');
        }

        $recorder = app(MembershipChargeRecorder::class);
        $cobrancas = app(AsaasMembershipProvider::class)
            ->listSubscriptionPayments($this->credentials($account), $subscription->provider_subscription_id);
        foreach ($cobrancas as $pagamento) {
            $recorder->registrar($subscription, (array) $pagamento, MembershipChargeRecorder::statusCru(data_get($pagamento, 'status')));
        }

        return count($cobrancas);
    }

    private function activeAccount(): PaymentAccount
    {
        $account = PaymentAccount::where('status', 'active')->first();
        if (! $account) {
            throw new PaymentNotConfiguredException('A barbearia ainda não configurou uma conta de recebimento.');
        }
        if (! $account->credit_card_enabled) {
            throw new PaymentNotConfiguredException('O recebimento por cartão ainda não está habilitado para esta barbearia.');
        }

        return $account;
    }

    private function credentials(PaymentAccount $account): PaymentCredentials
    {
        $environment = config('payments.asaas.environment', 'sandbox');
        $baseUrl = config('payments.asaas.base_url') ?: ($environment === 'production'
            ? 'https://api.asaas.com/v3'
            : 'https://sandbox.asaas.com/api/v3');
        $key = $account->access_token ?: config('payments.asaas.api_key');
        if (! $key) {
            throw new PaymentNotConfiguredException('Conta de recebimento sem credencial do Asaas.');
        }

        return new PaymentCredentials($account->provider, $environment, $baseUrl, $key, $account->provider_account_id);
    }

    private function cycle(string $cycle): string
    {
        return match ($cycle) {
            'trimestral' => 'QUARTERLY',
            'anual' => 'YEARLY',
            default => 'MONTHLY',
        };
    }

    private function brand(string $number): string
    {
        return match (true) {
            str_starts_with($number, '4') => 'Visa',
            preg_match('/^5[1-5]/', $number) === 1, preg_match('/^2(2[2-9]|[3-6]|7[01]|720)/', $number) === 1 => 'Mastercard',
            preg_match('/^3[47]/', $number) === 1 => 'American Express',
            preg_match('/^(4011|4312|4389|4514|4576|5041|5066|5067|509|6277|6362|6363|650|6516|6550)/', $number) === 1 => 'Elo',
            default => 'Cartão',
        };
    }

    private function assertOwner(Cliente $cliente, Assinatura $subscription): void
    {
        if ($subscription->cliente_id !== $cliente->id) {
            throw new MembershipBillingException('Assinatura inválida.');
        }
    }
}
