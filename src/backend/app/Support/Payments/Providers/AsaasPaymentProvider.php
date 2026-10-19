<?php

namespace App\Support\Payments\Providers;

use App\Support\Payments\Contracts\PaymentProvider;
use App\Support\Payments\PaymentCredentials;
use App\Support\Payments\PaymentCustomer;
use App\Support\Payments\PaymentRequest;
use App\Support\Payments\PaymentResult;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * Asaas (https://asaas.com) — primeiro provider. Toda a especificidade da API
 * fica AQUI; o domínio só conhece a interface PaymentProvider. Autentica pelo
 * header `access_token` (a chave nunca é logada).
 */
class AsaasPaymentProvider implements PaymentProvider
{
    public function createCustomer(PaymentCredentials $creds, PaymentCustomer $customer): PaymentResult
    {
        try {
            $resp = $this->client($creds)->post('/customers', array_filter([
                'name' => $customer->name,
                'email' => $customer->email,
                'mobilePhone' => $customer->phone,
                'cpfCnpj' => $customer->cpfCnpj,
                'externalReference' => $customer->externalReference,
            ], fn ($v) => $v !== null));

            return $resp->successful()
                ? PaymentResult::ok((string) data_get($resp->json(), 'id'))
                : $this->falhaHttp($resp);
        } catch (\Throwable $e) {
            return PaymentResult::fail('http_exception', $e->getMessage());
        }
    }

    public function updateCustomer(PaymentCredentials $creds, string $providerCustomerId, PaymentCustomer $customer): PaymentResult
    {
        try {
            $resp = $this->client($creds)->put("/customers/{$providerCustomerId}", array_filter([
                'name' => $customer->name,
                'email' => $customer->email,
                'mobilePhone' => $customer->phone,
                'cpfCnpj' => $customer->cpfCnpj,
                'externalReference' => $customer->externalReference,
            ], fn ($v) => $v !== null));

            return $resp->successful()
                ? PaymentResult::ok((string) data_get($resp->json(), 'id'))
                : $this->falhaHttp($resp);
        } catch (\Throwable $e) {
            return PaymentResult::fail('http_exception', $e->getMessage());
        }
    }

    public function createPixPayment(PaymentCredentials $creds, PaymentRequest $request): PaymentResult
    {
        try {
            // O customer já vem resolvido (reutilizado do CustomerPaymentProfile).
            $customerId = $request->providerCustomerId;
            if ($customerId === null || $customerId === '') {
                return PaymentResult::fail('customer_missing', 'Customer do provider não informado.');
            }

            $resp = $this->client($creds)->post('/payments', array_filter([
                'customer' => $customerId,
                'billingType' => 'PIX',
                'value' => $request->amount(),
                'dueDate' => $request->dueDate,
                'description' => $request->description,
                'externalReference' => $request->externalReference,
                'walletId' => $creds->walletId,
            ], fn ($v) => $v !== null));

            if (! $resp->successful()) {
                return $this->falhaHttp($resp);
            }

            $paymentId = (string) data_get($resp->json(), 'id');
            $status = (string) data_get($resp->json(), 'status');

            // 3) Busca o copia-e-cola + QR do PIX.
            $pix = $this->client($creds)
                ->retry(3, 200, throw: false)
                ->get("/payments/{$paymentId}/pixQrCode");
            $payload = $pix->successful() ? (string) data_get($pix->json(), 'payload') : '';
            $encoded = $pix->successful() ? (string) data_get($pix->json(), 'encodedImage') : '';

            // Cobrança sem QR/copia-e-cola não é utilizável pelo cliente. Mantém
            // o id remoto no resultado para o manager cancelá-la antes de liberar
            // o horário, evitando uma cobrança órfã que ainda pudesse ser paga.
            if (! $pix->successful() || $payload === '' || $encoded === '') {
                return PaymentResult::fail(
                    'pix_qr_unavailable',
                    $pix->successful()
                        ? 'O provedor não retornou o QR Code completo.'
                        : 'O provedor criou a cobrança, mas não retornou o QR Code.',
                    $paymentId,
                    $status,
                );
            }

            $expira = data_get($pix->json(), 'expirationDate');

            return PaymentResult::ok($paymentId, $status, $payload, $encoded, $expira);
        } catch (\Throwable $e) {
            return PaymentResult::fail('http_exception', $e->getMessage());
        }
    }

    /**
     * Cartão à vista (sem parcelamento): o Asaas autoriza na hora e devolve
     * CONFIRMED; recusa vem como erro HTTP com a descrição do motivo.
     */
    public function createCardPayment(PaymentCredentials $creds, PaymentRequest $request, string $creditCardToken, string $remoteIp): PaymentResult
    {
        try {
            $customerId = $request->providerCustomerId;
            if ($customerId === null || $customerId === '') {
                return PaymentResult::fail('customer_missing', 'Customer do provider não informado.');
            }

            $resp = $this->client($creds)->post('/payments', array_filter([
                'customer' => $customerId,
                'billingType' => 'CREDIT_CARD',
                'value' => $request->amount(),
                'dueDate' => $request->dueDate,
                'description' => $request->description,
                'externalReference' => $request->externalReference,
                'creditCardToken' => $creditCardToken,
                'remoteIp' => $remoteIp,
                'walletId' => $creds->walletId,
            ], fn ($v) => $v !== null));

            if (! $resp->successful()) {
                return $this->falhaHttp($resp);
            }

            return PaymentResult::ok((string) data_get($resp->json(), 'id'), (string) data_get($resp->json(), 'status'));
        } catch (\Throwable $e) {
            return PaymentResult::fail('http_exception', $e->getMessage());
        }
    }

    public function findPayment(PaymentCredentials $creds, string $providerPaymentId): PaymentResult
    {
        try {
            $resp = $this->client($creds)->get("/payments/{$providerPaymentId}");
            if (! $resp->successful()) {
                return $this->falhaHttp($resp);
            }

            return PaymentResult::ok($providerPaymentId, data_get($resp->json(), 'status'), refunds: (array) data_get($resp->json(), 'refunds', []));
        } catch (\Throwable $e) {
            return PaymentResult::fail('http_exception', $e->getMessage());
        }
    }

    public function cancelPayment(PaymentCredentials $creds, string $providerPaymentId): PaymentResult
    {
        try {
            $resp = $this->client($creds)->delete("/payments/{$providerPaymentId}");

            return $resp->successful()
                ? PaymentResult::ok($providerPaymentId, 'DELETED')
                : $this->falhaHttp($resp);
        } catch (\Throwable $e) {
            return PaymentResult::fail('http_exception', $e->getMessage());
        }
    }

    public function refundPayment(PaymentCredentials $creds, string $providerPaymentId): PaymentResult
    {
        try {
            $resp = $this->client($creds)->post("/payments/{$providerPaymentId}/refund");

            return $resp->successful()
                ? PaymentResult::ok($providerPaymentId, data_get($resp->json(), 'status'), refunds: (array) data_get($resp->json(), 'refunds', []))
                : $this->falhaHttp($resp);
        } catch (\Throwable $e) {
            return PaymentResult::fail('http_exception', $e->getMessage());
        }
    }

    private function client(PaymentCredentials $creds): PendingRequest
    {
        return Http::baseUrl($creds->baseUrl)
            ->asJson()
            ->withHeaders(['access_token' => $creds->apiKey]);
    }

    private function falhaHttp(Response $resp): PaymentResult
    {
        $codigo = (string) data_get($resp->json(), 'errors.0.code', (string) $resp->status());
        $mensagem = (string) data_get($resp->json(), 'errors.0.description');

        return PaymentResult::fail($codigo, $mensagem, httpStatus: $resp->status());
    }
}
