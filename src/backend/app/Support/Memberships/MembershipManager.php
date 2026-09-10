<?php

namespace App\Support\Memberships;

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

    /** @param array<string, mixed> $cardData */
    public function subscribe(Cliente $cliente, Plano $plano, array $cardData, string $remoteIp): Assinatura
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($cliente, $plano, $cardData, $remoteIp) {
            return Cache::lock("membership:subscribe:{$this->tenant->id}:{$cliente->id}", 75)->block(10, function () use ($cliente, $plano, $cardData, $remoteIp) {
                $existing = Assinatura::where('cliente_id', $cliente->id)
                    ->whereIn('status', ['ativo', 'inadimplente'])
                    ->latest()
                    ->first();

                if ($existing?->provider_subscription_id) {
                    if ($existing->plano_id !== $plano->id) {
                        throw new MembershipBillingException('Você já possui uma assinatura ativa. Cancele-a antes de trocar de plano.');
                    }

                    return $existing->load('card'); // retry idempotente
                }

                $account = $this->activeAccount();
                $creds = $this->credentials($account);
                $customerId = $this->providerCustomer($account, $creds, $cliente);
                $externalReference = "membership:{$this->tenant->id}:{$cliente->id}";
                $provider = app(AsaasMembershipProvider::class);

                // Recupera uma criação remota cujo retorno tenha se perdido.
                $remote = $provider->findActiveSubscription($creds, $externalReference);
                $card = null;
                if ($remote === null) {
                    $card = $this->tokenizeAndSaveCard($account, $creds, $cliente, $customerId, $cardData, $remoteIp);
                    try {
                        $remote = $provider->createSubscription(
                            $creds,
                            $customerId,
                            $card->provider_token,
                            (int) round(((float) $plano->preco_mensal) * 100),
                            $this->cycle($plano->ciclo),
                            now($this->tenant->timezone ?: config('tenant.timezone'))->toDateString(),
                            "{$this->tenant->nome} — {$plano->nome}",
                            $externalReference,
                            $remoteIp,
                        );
                    } catch (\Throwable $e) {
                        // A tokenização acontece antes da assinatura. Se o provider
                        // recusar a recorrência, não deixe um cartão órfão na carteira.
                        $card->delete();
                        throw $e;
                    }
                }

                $providerId = (string) data_get($remote, 'id');
                if ($providerId === '') {
                    throw new MembershipBillingException('O provedor não retornou o identificador da assinatura.');
                }
                $nextDueDate = (string) data_get($remote, 'nextDueDate', now()->toDateString());

                return DB::transaction(function () use ($existing, $cliente, $plano, $card, $providerId, $nextDueDate) {
                    $subscription = $existing ?? new Assinatura(['id' => (string) Str::ulid()]);
                    $subscription->fill([
                        'cliente_id' => $cliente->id,
                        'cliente_nome' => $cliente->nome,
                        'plano_id' => $plano->id,
                        'plano_nome' => $plano->nome,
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

                    return $subscription->fresh()->load('card');
                });
            });
        });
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
                $subscription->update(['status' => 'cancelado', 'canceled_at' => now()]);
                if ($cliente->plano_id === $subscription->plano_id) {
                    $cliente->update(['plano_id' => null]);
                }
            });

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
