<?php

namespace App\Support\SaasBilling;

use App\Enums\SaasBillingType;
use App\Enums\SaasInvoiceStatus;
use App\Jobs\PrepareSaasRecurrence;
use App\Models\SaasBillingProfile;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use Illuminate\Support\Facades\Cache;

/**
 * Autoatendimento da mensalidade pelo DONO (área Faturas do painel): dados de
 * cobrança e forma de pagamento da recorrência (o pagamento de UMA fatura fica em
 * SaasInvoicePaymentService). Opera só na conta Asaas da PLATAFORMA e no
 * customer do tenant — nunca na conta de recebimento da barbearia nem nos
 * cartões dos clientes dela.
 *
 * Regras: o backend decide tudo (preço, vencimento, status); trocar a forma de
 * pagamento vale para as PRÓXIMAS cobranças e nunca cria dívida nova; só a
 * confirmação financeira do provider (webhook/reconciliação/consulta) marca uma
 * fatura como paga e libera acesso.
 */
class SaasBillingSelfService
{
    public function __construct(private readonly SaasBillingManager $manager) {}

    public function perfil(Tenant $tenant): SaasBillingProfile
    {
        return $this->manager->perfil($tenant);
    }

    /**
     * @param  array{name: string, email: string, cpfCnpj: string, postalCode: string, addressNumber: string, phone: string}  $dados
     */
    public function atualizarDadosCobranca(Tenant $tenant, array $dados, ?string $actorId = null): SaasBillingProfile
    {
        $perfil = $this->perfil($tenant);
        $perfil->fill([
            'billing_name' => $dados['name'],
            'billing_email' => mb_strtolower($dados['email']),
            'billing_cpf_cnpj' => $dados['cpfCnpj'],
            'billing_postal_code' => $dados['postalCode'],
            'billing_address_number' => $dados['addressNumber'],
            'billing_phone' => $dados['phone'],
        ]);

        // Remote-first: com customer já criado, atualiza no Asaas antes de gravar.
        if (filled($perfil->provider_customer_id)) {
            $resultado = $this->manager->providerAtivo()
                ->updateCustomer($perfil->provider_customer_id, $this->manager->dadosDoCliente($tenant, $perfil));
            if (! $resultado->success) {
                throw new SaasBillingActionException(
                    'Não foi possível atualizar os dados de cobrança agora. Tente novamente em instantes.',
                    $resultado->errorCode === 'http_exception' ? 503 : 422,
                );
            }
        }

        $perfil->save();
        SaasAudit::log('billing_profile_updated', $tenant->id, $tenant->currentSaasSubscription()?->id, [], 'tenant_owner', $actorId);

        $this->prepararRecorrenciaSeFaltar($tenant);

        return $perfil;
    }

    /**
     * Define a forma de pagamento da recorrência. Cartão exige dados de cobrança
     * completos e consentimento explícito para cobrança automática; o cartão novo
     * é tokenizado no customer da plataforma (PAN/CVV não são persistidos nem
     * logados — só token cifrado, bandeira e últimos 4).
     *
     * @param  array{number: string, holderName: string, expiryMonth: string, expiryYear: string, ccv: string}|null  $cartao
     * @return array{message: string}
     */
    public function definirFormaPagamento(Tenant $tenant, SaasBillingType $tipo, ?array $cartao, bool $consentimento, string $ip, ?string $actorId = null): array
    {
        $sub = $this->manager->assinaturaVigente($tenant) ?? $tenant->currentSaasSubscription();
        $plano = $sub ? SaasPlan::find($sub->saas_plan_id) : null;
        if (! $plano || (float) $plano->preco <= 0) {
            throw new SaasBillingActionException('Seu plano atual não tem cobrança. Não é preciso definir forma de pagamento.');
        }

        $lock = Cache::lock('saas-payment-method:'.$tenant->id, 90);
        if (! $lock->get()) {
            throw new SaasBillingActionException('Já estamos processando uma alteração da forma de pagamento. Aguarde um instante.', 409);
        }

        try {
            $perfil = $this->perfil($tenant);
            $anterior = $perfil->billing_type ?? SaasBillingType::Pix;
            $cartaoNovo = null;

            if ($tipo === SaasBillingType::CreditCard) {
                if (! $consentimento) {
                    throw new SaasBillingActionException('Autorize a cobrança automática no cartão para continuar.');
                }
                if (! $perfil->dadosDeCobrancaCompletos()) {
                    throw new SaasBillingActionException('Complete os dados de cobrança antes de cadastrar o cartão.', 422, 'missing_billing_data');
                }
                if ($cartao !== null) {
                    $cartaoNovo = $this->tokenizar($tenant, $perfil, $cartao, $ip);
                } elseif (! $perfil->temCartao()) {
                    throw new SaasBillingActionException('Informe os dados do cartão.');
                }
            }

            $token = $cartaoNovo['token'] ?? $perfil->card_token;
            $remota = $sub?->provider_subscription_id;
            if ($remota) {
                $provider = $this->manager->providerAtivo();

                if ($tipo !== $anterior) {
                    $r = $provider->updateSubscriptionBillingType($remota, $tipo->value);
                    if (! $r->success) {
                        throw $this->falhaProvider($r->errorCode);
                    }
                }

                if ($tipo === SaasBillingType::CreditCard) {
                    $r = $provider->updateSubscriptionCard($remota, (string) $token, $ip);
                    if (! $r->success) {
                        // Compensação: volta a forma anterior para não deixar a
                        // recorrência em cartão sem cartão válido vinculado.
                        if ($tipo !== $anterior) {
                            $provider->updateSubscriptionBillingType($remota, $anterior->value);
                        }
                        throw $this->falhaProvider($r->errorCode, cartao: true);
                    }
                }
            }

            $campos = ['billing_type' => $tipo];
            if ($cartaoNovo) {
                $campos += [
                    'card_token' => $cartaoNovo['token'],
                    'card_brand' => $cartaoNovo['brand'],
                    'card_last4' => $cartaoNovo['last4'],
                ];
            }
            if ($tipo === SaasBillingType::CreditCard) {
                // Consentimento registrado a cada autorização (inclui troca de cartão).
                $campos += ['card_authorized_at' => now(), 'card_authorized_ip' => $ip];
            }
            $perfil->update($campos);

            SaasAudit::log('payment_method_changed', $tenant->id, $sub?->id, [
                'from' => $anterior->value,
                'to' => $tipo->value,
                'card_replaced' => $cartaoNovo !== null,
                'remote' => (bool) $remota,
            ], 'tenant_owner', $actorId);
        } finally {
            $lock->release();
        }

        $this->prepararRecorrenciaSeFaltar($tenant);

        return ['message' => $this->mensagemEfeito($tipo, $sub)];
    }

    /** Dispara a criação da recorrência remota quando o contrato pago ainda não a tem. */
    public function prepararRecorrenciaSeFaltar(Tenant $tenant): void
    {
        $sub = $this->manager->assinaturaVigente($tenant);
        if (! $sub || $sub->provider_subscription_id) {
            return;
        }
        $plano = SaasPlan::find($sub->saas_plan_id);
        if ($plano && (float) $plano->preco > 0) {
            PrepareSaasRecurrence::dispatch($tenant->id)->afterCommit();
        }
    }

    /* ------------------------------------------------------------------ */

    /**
     * @param  array{number: string, holderName: string, expiryMonth: string, expiryYear: string, ccv: string}  $cartao
     * @return array{token: string, brand: ?string, last4: ?string}
     */
    private function tokenizar(Tenant $tenant, SaasBillingProfile $perfil, array $cartao, string $ip): array
    {
        try {
            $customerId = $this->manager->resolveCustomer($tenant);
        } catch (\RuntimeException $e) {
            throw new SaasBillingActionException('Não foi possível preparar sua conta de cobrança agora. Tente novamente em instantes.', 503);
        }
        $perfil->refresh();

        $r = $this->manager->providerAtivo()->tokenizeCard($customerId, [
            'holderName' => $cartao['holderName'],
            'number' => preg_replace('/\D/', '', $cartao['number']),
            'expiryMonth' => str_pad($cartao['expiryMonth'], 2, '0', STR_PAD_LEFT),
            'expiryYear' => strlen($cartao['expiryYear']) === 2 ? '20'.$cartao['expiryYear'] : $cartao['expiryYear'],
            'ccv' => $cartao['ccv'],
        ], [
            'name' => (string) $perfil->billing_name,
            'email' => (string) $perfil->billing_email,
            'cpfCnpj' => (string) $perfil->billing_cpf_cnpj,
            'postalCode' => (string) $perfil->billing_postal_code,
            'addressNumber' => (string) $perfil->billing_address_number,
            'phone' => (string) $perfil->billing_phone,
        ], $ip);

        if (! $r->success || ! $r->id) {
            throw $this->falhaProvider($r->errorCode, cartao: true);
        }

        return ['token' => $r->id, 'brand' => $r->data['brand'] ?? null, 'last4' => $r->data['last4'] ?? null];
    }

    private function falhaProvider(?string $codigo, bool $cartao = false): SaasBillingActionException
    {
        if ($codigo === 'http_exception') {
            return new SaasBillingActionException('O provedor de pagamento não respondeu. Nada foi alterado; tente novamente em instantes.', 503);
        }

        return new SaasBillingActionException($cartao
            ? 'Não foi possível validar este cartão. Confira os dados ou use outro cartão.'
            : 'Não foi possível alterar a forma de pagamento agora. Tente novamente.');
    }

    private function mensagemEfeito(SaasBillingType $tipo, ?SaasSubscription $sub): string
    {
        $temAberta = $sub && SaasInvoice::where('saas_subscription_id', $sub->id)
            ->whereIn('status', [SaasInvoiceStatus::Pending->value, SaasInvoiceStatus::Expired->value])
            ->exists();

        $base = match ($tipo) {
            SaasBillingType::CreditCard => 'Pronto! As próximas mensalidades serão cobradas automaticamente no cartão.',
            SaasBillingType::Pix => 'Pronto! As próximas mensalidades serão emitidas por PIX.',
            SaasBillingType::Boleto => 'Pronto! As próximas mensalidades serão emitidas por boleto.',
        };

        return $temAberta
            ? $base.' Faturas já emitidas mantêm a forma original — você pode pagá-las pelas instruções de cada uma.'
            : $base;
    }
}
