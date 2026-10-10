<?php

namespace App\Support\Payments\Providers;

use App\Support\Payments\AsaasConnectionException;
use App\Support\Payments\PaymentCredentials;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * Chamadas de CONTA ao Asaas (não de cobrança): validar a chave do dono, ler os
 * dados da conta, conferir chaves Pix e manter o webhook. Separado do
 * AsaasPaymentProvider porque não faz parte do contrato de cobrança.
 * A chave vive só no header; nunca é logada nem devolvida.
 */
class AsaasAccountApi
{
    /** Eventos que o sistema trata (AsaasStatusMapper + recorrências do Plano Clube). */
    public const EVENTOS = [
        'PAYMENT_CREATED', 'PAYMENT_UPDATED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_OVERDUE',
        'PAYMENT_DELETED', 'PAYMENT_REFUNDED', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS',
    ];

    /** walletId da conta; a chamada também prova que a chave vale neste ambiente. */
    public function carteira(PaymentCredentials $creds): string
    {
        $resp = $this->chamar(fn () => $this->client($creds)->get('/wallets'));

        if (in_array($resp->status(), [401, 403], true)) {
            throw new AsaasConnectionException('invalid_key', $this->mensagemChaveInvalida($creds));
        }
        if (! $resp->successful()) {
            throw new AsaasConnectionException('provider_error', $this->mensagemFalha($resp));
        }

        $walletId = (string) data_get($resp->json(), 'data.0.id', '');
        if ($walletId === '') {
            throw new AsaasConnectionException('provider_error', 'O Asaas não informou a carteira desta conta. Tente de novo em instantes.');
        }

        return $walletId;
    }

    /**
     * Nome e e-mail da conta, só para o dono reconhecer qual conta conectou.
     *
     * @return array{nome: ?string, email: ?string}
     */
    public function dadosComerciais(PaymentCredentials $creds): array
    {
        try {
            $resp = $this->client($creds)->get('/myAccount/commercialInfo');
        } catch (\Throwable) {
            return ['nome' => null, 'email' => null];
        }
        if (! $resp->successful()) {
            return ['nome' => null, 'email' => null];
        }

        $nome = data_get($resp->json(), 'tradingName') ?: data_get($resp->json(), 'companyName') ?: data_get($resp->json(), 'name');

        return [
            'nome' => filled($nome) ? mb_substr((string) $nome, 0, 160) : null,
            'email' => filled(data_get($resp->json(), 'email')) ? mb_substr((string) data_get($resp->json(), 'email'), 0, 160) : null,
        ];
    }

    /** A conta tem chave Pix ativa? null = não deu para saber (não bloqueia). */
    public function temChavePix(PaymentCredentials $creds): ?bool
    {
        try {
            $resp = $this->client($creds)->get('/pix/addressKeys', ['status' => 'ACTIVE', 'limit' => 1]);
        } catch (\Throwable) {
            return null;
        }

        return $resp->successful() ? (int) data_get($resp->json(), 'totalCount', count((array) data_get($resp->json(), 'data', []))) > 0 : null;
    }

    /**
     * Cria o webhook da barbearia ou atualiza o que já aponta para a mesma URL
     * (reconectar não duplica). Devolve o id do webhook no Asaas.
     */
    public function garantirWebhook(PaymentCredentials $creds, string $url, string $token, string $email, string $nome): string
    {
        $corpo = [
            'name' => mb_substr($nome, 0, 60),
            'url' => $url,
            'email' => $email,
            'enabled' => true,
            'interrupted' => false,
            'apiVersion' => 3,
            'authToken' => $token,
            'sendType' => 'SEQUENTIALLY',
            'events' => self::EVENTOS,
        ];

        $existente = $this->webhookDaUrl($creds, $url);
        $resp = $this->chamar(fn () => $existente
            ? $this->client($creds)->put("/webhooks/{$existente}", $corpo)
            : $this->client($creds)->post('/webhooks', $corpo));

        if (! $resp->successful()) {
            throw new AsaasConnectionException('webhook_failed', 'O Asaas recusou o aviso automático de pagamento: '.$this->mensagemFalha($resp));
        }

        return (string) (data_get($resp->json(), 'id') ?: $existente);
    }

    private function webhookDaUrl(PaymentCredentials $creds, string $url): ?string
    {
        try {
            $resp = $this->client($creds)->get('/webhooks', ['limit' => 100]);
        } catch (\Throwable) {
            return null;
        }
        if (! $resp->successful()) {
            return null;
        }

        foreach ((array) data_get($resp->json(), 'data', []) as $webhook) {
            if (rtrim((string) data_get($webhook, 'url'), '/') === rtrim($url, '/')) {
                return (string) data_get($webhook, 'id');
            }
        }

        return null;
    }

    /** @param  callable(): Response  $chamada */
    private function chamar(callable $chamada): Response
    {
        try {
            return $chamada();
        } catch (ConnectionException) {
            throw new AsaasConnectionException('unreachable', 'Não conseguimos falar com o Asaas agora. Tente de novo em instantes.');
        }
    }

    private function client(PaymentCredentials $creds): PendingRequest
    {
        return Http::baseUrl($creds->baseUrl)
            ->asJson()
            ->timeout(20)
            ->connectTimeout(5)
            ->withHeaders(['access_token' => $creds->apiKey]);
    }

    private function mensagemChaveInvalida(PaymentCredentials $creds): string
    {
        return $creds->environment === 'production'
            ? 'O Asaas não aceitou esta chave. Gere uma chave de API na sua conta (Integrações › Chaves de API) e cole a chave inteira.'
            : 'O Asaas não aceitou esta chave. Este ambiente é de testes: use uma chave da sua conta Sandbox (sandbox.asaas.com › Integrações › Chaves de API).';
    }

    private function mensagemFalha(Response $resp): string
    {
        $descricao = trim((string) data_get($resp->json(), 'errors.0.description', ''));

        return $descricao !== '' ? $descricao : 'o Asaas respondeu com erro '.$resp->status().'. Tente de novo em instantes.';
    }
}
