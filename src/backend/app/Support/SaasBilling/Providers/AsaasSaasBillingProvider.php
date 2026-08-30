<?php

namespace App\Support\SaasBilling\Providers;

use App\Support\SaasBilling\AsaasClient;
use App\Support\SaasBilling\Contracts\SaasBillingProvider;
use App\Support\SaasBilling\SaasBillingCustomer;
use App\Support\SaasBilling\SaasBillingResult;
use App\Support\SaasBilling\SaasSubscriptionRequest;
use Illuminate\Http\Client\Response;

/**
 * Billing SaaS via Asaas — assinatura recorrente nativa (`/subscriptions`), que
 * gera uma cobrança por ciclo. Usa a conta DA PLATAFORMA (AsaasClient). Toda a
 * especificidade do Asaas fica aqui; o domínio só conhece a interface.
 */
class AsaasSaasBillingProvider implements SaasBillingProvider
{
    public function __construct(private readonly AsaasClient $client) {}

    public function createCustomer(SaasBillingCustomer $customer): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->post('/customers', array_filter([
                'name' => $customer->name,
                'email' => $customer->email,
                'cpfCnpj' => $customer->cpfCnpj,
                'mobilePhone' => $customer->phone,
                'externalReference' => $customer->externalReference,
            ], fn ($v) => $v !== null));

            return $resp->successful()
                ? SaasBillingResult::ok((string) data_get($resp->json(), 'id'))
                : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function createSubscription(SaasSubscriptionRequest $request): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->post('/subscriptions', [
                'customer' => $request->customerId,
                'billingType' => $request->billingType,
                'cycle' => $request->cycle,
                'value' => $request->amount(),
                'nextDueDate' => $request->nextDueDate,
                'description' => $request->description,
                'externalReference' => $request->externalReference,
            ]);

            if (! $resp->successful()) {
                return $this->falha($resp);
            }

            return SaasBillingResult::ok(
                (string) data_get($resp->json(), 'id'),
                (string) data_get($resp->json(), 'status'),
                ['nextDueDate' => data_get($resp->json(), 'nextDueDate')],
            );
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function findSubscriptionByExternalReference(string $externalReference): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->get('/subscriptions', ['externalReference' => $externalReference]);

            if (! $resp->successful()) {
                return $this->falha($resp);
            }

            $lista = (array) data_get($resp->json(), 'data', []);

            // Considera o ESTADO remoto: só é REUTILIZÁVEL a assinatura ainda viva
            // (não deletada e status ACTIVE). Uma cancelada/expirada NÃO deve ser
            // ressuscitada. Procura a primeira ATIVA entre os resultados — assim,
            // se já recriamos uma nova ativa, é ela que passa a ser reaproveitada.
            $ativa = null;
            foreach ($lista as $item) {
                if (! (bool) data_get($item, 'deleted', false) && (string) data_get($item, 'status') === 'ACTIVE') {
                    $ativa = $item;
                    break;
                }
            }

            if ($ativa !== null) {
                return SaasBillingResult::ok(
                    (string) data_get($ativa, 'id'),
                    (string) data_get($ativa, 'status'),
                    ['found' => true, 'reusable' => true, 'deleted' => false],
                );
            }

            $qualquer = $lista[0] ?? null;
            if ($qualquer !== null) {
                // Existe remota, mas NÃO reutilizável (cancelada/expirada/inativa).
                return SaasBillingResult::ok(
                    (string) data_get($qualquer, 'id'),
                    (string) data_get($qualquer, 'status'),
                    ['found' => true, 'reusable' => false, 'deleted' => (bool) data_get($qualquer, 'deleted', false)],
                );
            }

            return SaasBillingResult::ok(null, null, ['found' => false, 'reusable' => false]);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function listSubscriptionPayments(string $subscriptionId): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->get("/subscriptions/{$subscriptionId}/payments");

            return $resp->successful()
                ? SaasBillingResult::ok($subscriptionId, null, ['payments' => data_get($resp->json(), 'data', [])])
                : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function updateSubscription(string $subscriptionId, int $amountCents, string $cycle): SaasBillingResult
    {
        try {
            // Asaas atualiza assinatura via POST /subscriptions/{id}. Política "vale
            // no próximo ciclo": não mexe nas cobranças já geradas (updatePendingPayments=false).
            $resp = $this->client->request()->post("/subscriptions/{$subscriptionId}", [
                'value' => round($amountCents / 100, 2),
                'cycle' => $cycle,
                'updatePendingPayments' => false,
            ]);

            return $resp->successful()
                ? SaasBillingResult::ok($subscriptionId, (string) data_get($resp->json(), 'status'), ['value' => data_get($resp->json(), 'value')])
                : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function cancelSubscription(string $subscriptionId): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->delete("/subscriptions/{$subscriptionId}");

            return $resp->successful()
                ? SaasBillingResult::ok($subscriptionId, 'DELETED')
                : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function getSubscription(string $subscriptionId): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->get("/subscriptions/{$subscriptionId}");

            return $resp->successful()
                ? SaasBillingResult::ok($subscriptionId, (string) data_get($resp->json(), 'status'), ['value' => data_get($resp->json(), 'value')])
                : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function getPayment(string $paymentId): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->get("/payments/{$paymentId}");

            return $resp->successful()
                ? SaasBillingResult::ok($paymentId, (string) data_get($resp->json(), 'status'))
                : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    private function falha(Response $resp): SaasBillingResult
    {
        return SaasBillingResult::fail(
            (string) data_get($resp->json(), 'errors.0.code', (string) $resp->status()),
            (string) data_get($resp->json(), 'errors.0.description'),
        );
    }
}
