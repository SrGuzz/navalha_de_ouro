<?php

namespace App\Support\Memberships;

use App\Support\Payments\PaymentCredentials;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/** Operações Asaas exclusivas da recorrência cliente → barbearia. */
class AsaasMembershipProvider
{
    /** @param array<string, mixed> $card @param array<string, mixed> $holder */
    public function tokenize(
        PaymentCredentials $creds,
        string $customerId,
        array $card,
        array $holder,
        string $remoteIp,
    ): string {
        $response = $this->request(fn () => $this->client($creds)->post('/creditCard/tokenizeCreditCard', [
            'customer' => $customerId,
            'creditCard' => $card,
            'creditCardHolderInfo' => $holder,
            'remoteIp' => $remoteIp,
        ]), 'Não foi possível validar o cartão.');

        $this->ensureSuccess($response, 'Não foi possível validar o cartão.');
        $token = (string) data_get($response->json(), 'creditCardToken');
        if ($token === '') {
            throw new MembershipBillingException('O provedor não retornou o token do cartão.');
        }

        return $token;
    }

    /** @return array<string, mixed>|null */
    public function findActiveSubscription(PaymentCredentials $creds, string $externalReference): ?array
    {
        $response = $this->request(fn () => $this->client($creds)->get('/subscriptions', [
            'externalReference' => $externalReference,
            'status' => 'ACTIVE',
            'limit' => 1,
        ]), 'Não foi possível consultar a assinatura.');
        $this->ensureSuccess($response, 'Não foi possível consultar a assinatura.');

        return data_get($response->json(), 'data.0');
    }

    /** @return array<string, mixed> */
    public function createSubscription(
        PaymentCredentials $creds,
        string $customerId,
        string $cardToken,
        int $amountCents,
        string $cycle,
        string $nextDueDate,
        string $description,
        string $externalReference,
        string $remoteIp,
    ): array {
        $response = $this->request(fn () => $this->client($creds)->post('/subscriptions', [
            'customer' => $customerId,
            'billingType' => 'CREDIT_CARD',
            'value' => round($amountCents / 100, 2),
            'cycle' => $cycle,
            'nextDueDate' => $nextDueDate,
            'description' => $description,
            'externalReference' => $externalReference,
            'creditCardToken' => $cardToken,
            'remoteIp' => $remoteIp,
        ]), 'Não foi possível criar a assinatura no cartão.');
        $this->ensureSuccess($response, 'Não foi possível criar a assinatura no cartão.');

        return (array) $response->json();
    }

    public function updateSubscriptionCard(
        PaymentCredentials $creds,
        string $subscriptionId,
        string $cardToken,
        string $remoteIp,
    ): void {
        $response = $this->request(fn () => $this->client($creds)->put("/subscriptions/{$subscriptionId}/creditCard", [
            'creditCardToken' => $cardToken,
            'remoteIp' => $remoteIp,
        ]), 'Não foi possível trocar o cartão da assinatura.');
        $this->ensureSuccess($response, 'Não foi possível trocar o cartão da assinatura.');
    }

    public function updateSubscriptionTerms(
        PaymentCredentials $creds,
        string $subscriptionId,
        int $amountCents,
        string $cycle,
    ): void {
        $response = $this->request(fn () => $this->client($creds)->put("/subscriptions/{$subscriptionId}", [
            'value' => round($amountCents / 100, 2),
            'cycle' => $cycle,
            // A cobrança já emitida mantém o contrato anterior; a mudança
            // passa a valer a partir do próximo ciclo.
            'updatePendingPayments' => false,
        ]), 'Não foi possível atualizar o plano da assinatura.');

        $this->ensureSuccess($response, 'Não foi possível atualizar o plano da assinatura.');
    }

    public function cancelSubscription(PaymentCredentials $creds, string $subscriptionId): void
    {
        $response = $this->request(
            fn () => $this->client($creds)->delete("/subscriptions/{$subscriptionId}"),
            'Não foi possível cancelar a assinatura.',
        );
        $this->ensureSuccess($response, 'Não foi possível cancelar a assinatura.');
    }

    /**
     * Todas as cobranças de uma recorrência (paginado no provider). Só leitura:
     * usado para recuperar o histórico (extrato) de cobranças antigas.
     *
     * @return array<int, array<string, mixed>>
     */
    public function listSubscriptionPayments(PaymentCredentials $creds, string $subscriptionId): array
    {
        $todas = [];
        $offset = 0;
        do {
            $response = $this->request(fn () => $this->client($creds)->timeout(20)->get("/subscriptions/{$subscriptionId}/payments", [
                'offset' => $offset,
                'limit' => 100,
            ]), 'Não foi possível consultar as cobranças da assinatura.');
            $this->ensureSuccess($response, 'Não foi possível consultar as cobranças da assinatura.');

            $pagina = (array) data_get($response->json(), 'data', []);
            array_push($todas, ...$pagina);
            $offset += 100;
        } while (data_get($response->json(), 'hasMore') === true && $offset < 2000);

        return $todas;
    }

    private function client(PaymentCredentials $creds): PendingRequest
    {
        // A documentação do Asaas recomenda ao menos 60 segundos para operações
        // de cartão e alerta para não repetir automaticamente em caso de timeout.
        return Http::baseUrl($creds->baseUrl)
            ->asJson()
            ->timeout(65)
            ->connectTimeout(10)
            ->withHeaders(['access_token' => $creds->apiKey]);
    }

    private function ensureSuccess(Response $response, string $fallback): void
    {
        if ($response->successful()) {
            return;
        }

        $message = (string) data_get($response->json(), 'errors.0.description', $fallback);
        if (in_array($response->status(), [400, 401, 403, 404, 422], true)) {
            throw new MembershipProviderRejectedException($message !== '' ? $message : $fallback);
        }
        throw new MembershipBillingException($message !== '' ? $message : $fallback);
    }

    /** @param callable(): Response $callback */
    private function request(callable $callback, string $fallback): Response
    {
        try {
            return $callback();
        } catch (MembershipBillingException $e) {
            throw $e;
        } catch (\Throwable) {
            throw new MembershipBillingException($fallback);
        }
    }
}
