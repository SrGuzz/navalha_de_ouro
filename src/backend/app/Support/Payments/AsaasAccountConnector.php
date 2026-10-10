<?php

namespace App\Support\Payments;

use App\Models\Assinatura;
use App\Models\CustomerCard;
use App\Models\CustomerPaymentProfile;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Payments\Providers\AsaasAccountApi;
use App\Support\Tenant\TenantAudit;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * O dono conecta a PRÓPRIA conta Asaas colando a chave de API:
 *
 *   1. a chave é validada no Asaas (carteira) antes de qualquer gravação;
 *   2. o webhook da barbearia é criado (ou atualizado) na conta dela, com uma
 *      URL e um token só desta conta — nunca o token global da plataforma;
 *   3. só então a conta fica ativa (a anterior, se for outra, fica inativa e
 *      guarda a chave para estornos e conferência dos pagamentos antigos).
 *
 * Qualquer falha no meio não grava nada: a barbearia continua como estava.
 */
class AsaasAccountConnector
{
    public function __construct(private readonly AsaasAccountApi $api) {}

    public function conectar(Tenant $tenant, string $apiKey, User $por): PaymentAccount
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($tenant, $apiKey, $por) {
            $apiKey = trim($apiKey);
            $this->conferirAmbiente($apiKey);

            $creds = PaymentCredentials::asaas($apiKey);
            $walletId = $this->api->carteira($creds);
            $dados = $this->api->dadosComerciais($creds);
            $chavePix = $this->api->temChavePix($creds);

            $atual = PaymentAccount::where('provider', 'asaas')->where('status', 'active')->first();
            // Mesma conta (outra chave dela) → atualiza o registro. Conta diferente
            // → registro novo: os pagamentos antigos continuam ligados à conta deles.
            $reaproveitar = $atual && ($atual->provider_account_id === $walletId || ! $this->temPagamentos($atual));
            $conta = $reaproveitar ? $atual : new PaymentAccount(['id' => (string) Str::ulid()]);

            $webhookToken = Str::random(64);
            $webhookId = $this->api->garantirWebhook(
                $creds,
                $this->urlWebhook($conta->id),
                $webhookToken,
                (string) ($por->email ?: $dados['email'] ?: ''),
                'AW Code — '.$tenant->nome,
            );

            DB::transaction(function () use ($conta, $atual, $reaproveitar, $apiKey, $walletId, $dados, $chavePix, $webhookId, $webhookToken, $por) {
                if ($atual && ! $reaproveitar) {
                    $atual->update(['status' => 'inactive']);
                }

                $conta->fill([
                    'provider' => 'asaas',
                    'environment' => PaymentCredentials::ambienteAsaas(),
                    'provider_account_id' => $walletId,
                    'account_name' => $dados['nome'],
                    'account_email' => $dados['email'],
                    'access_token' => $apiKey,
                    'webhook_id' => $webhookId,
                    'webhook_token' => $webhookToken,
                    'status' => 'active',
                    // Sem chave Pix o Asaas não gera o QR Code; sem como saber, mantém o que havia.
                    'pix_enabled' => $chavePix ?? ($conta->exists ? $conta->pix_enabled : true),
                    'credit_card_enabled' => $conta->exists ? (bool) $conta->credit_card_enabled : false,
                    'connected_at' => now(),
                    'connected_by' => $por->id,
                ])->save();
            });

            TenantAudit::log('payment_account_connected', 'payment_account', $conta->id, [
                'provider' => 'asaas',
                'replaced' => $atual !== null && ! $reaproveitar,
            ]);

            return $conta->fresh();
        });
    }

    /**
     * Liga/desliga PIX e cartão. PIX só liga com chave Pix ativa na conta.
     *
     * @param  array{pix?: bool, cartao?: bool}  $metodos
     */
    public function atualizarMetodos(Tenant $tenant, PaymentAccount $conta, array $metodos): PaymentAccount
    {
        $pix = $metodos['pix'] ?? (bool) $conta->pix_enabled;
        $cartao = $metodos['cartao'] ?? (bool) $conta->credit_card_enabled;

        if (! $pix && ! $cartao && $tenant->pagamentoOnlineAtivo()) {
            throw new AsaasConnectionException('no_method', 'Deixe o PIX ou o cartão ligado, ou desligue antes o pagamento online.');
        }

        if ($pix && ! $conta->pix_enabled
            && $this->api->temChavePix(PaymentCredentials::asaas((string) $conta->access_token, $conta->provider_account_id)) === false) {
            throw new AsaasConnectionException('no_pix_key', 'Sua conta Asaas ainda não tem chave Pix. Cadastre uma em Pix › Minhas chaves no Asaas e tente de novo.');
        }

        $conta->update(['pix_enabled' => $pix, 'credit_card_enabled' => $cartao]);
        TenantAudit::log('payment_methods_changed', 'payment_account', $conta->id, ['pix' => $pix, 'cartao' => $cartao]);

        return $conta->fresh();
    }

    public function urlWebhook(string $contaId): string
    {
        return rtrim((string) config('app.url'), '/').'/api/webhooks/payments/asaas/'.$contaId;
    }

    /** Chaves novas do Asaas trazem o ambiente no prefixo; avisa antes de chamar a API. */
    private function conferirAmbiente(string $apiKey): void
    {
        $producao = PaymentCredentials::ambienteAsaas() === 'production';

        if ($producao && str_contains($apiKey, '_hmlg_')) {
            throw new AsaasConnectionException('wrong_environment', 'Esta é uma chave de testes (Sandbox). Use a chave de API da sua conta Asaas de produção.');
        }
        if (! $producao && str_contains($apiKey, '_prod_')) {
            throw new AsaasConnectionException('wrong_environment', 'Esta é uma chave de produção. Este ambiente é de testes: use a chave da sua conta Sandbox (sandbox.asaas.com).');
        }
    }

    /** Algo já depende desta conta no Asaas (cobranças, clientes, cartões, recorrências)? */
    private function temPagamentos(PaymentAccount $conta): bool
    {
        return Payment::where('payment_account_id', $conta->id)->exists()
            || CustomerPaymentProfile::where('payment_account_id', $conta->id)->exists()
            || CustomerCard::where('payment_account_id', $conta->id)->exists()
            || Assinatura::where('payment_account_id', $conta->id)->exists();
    }
}
