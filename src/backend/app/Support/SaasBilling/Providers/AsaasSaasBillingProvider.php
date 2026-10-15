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
                'postalCode' => $customer->postalCode,
                'addressNumber' => $customer->addressNumber,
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
            $resp = $this->client->request()->post('/subscriptions', array_filter([
                'customer' => $request->customerId,
                'billingType' => $request->billingType,
                'cycle' => $request->cycle,
                'value' => $request->amount(),
                'nextDueDate' => $request->nextDueDate,
                'description' => $request->description,
                'externalReference' => $request->externalReference,
                'creditCardToken' => $request->creditCardToken,
                'remoteIp' => $request->remoteIp,
            ], fn ($v) => $v !== null));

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
                    ['found' => true, 'reusable' => true, 'deleted' => false, 'value' => data_get($ativa, 'value')],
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

    public function updateSubscription(string $subscriptionId, int $amountCents, string $cycle, bool $atualizarPendentes = false): SaasBillingResult
    {
        try {
            // Asaas atualiza assinatura via POST /subscriptions/{id}. Política "vale
            // no próximo ciclo": por padrão não mexe nas cobranças já geradas; quando
            // o valor diminui, as pendentes também baixam (o dono não paga mais um
            // mês no valor antigo).
            $resp = $this->client->request()->post("/subscriptions/{$subscriptionId}", [
                'value' => round($amountCents / 100, 2),
                'cycle' => $cycle,
                'updatePendingPayments' => $atualizarPendentes,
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
                ? SaasBillingResult::ok($paymentId, (string) data_get($resp->json(), 'status'), ['payment' => self::normalizarPagamento((array) $resp->json())])
                : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    /**
     * Campos da cobrança que o billing usa — nunca dados de cartão além de
     * bandeira/últimos 4.
     *
     * @param  array<string, mixed>  $p
     * @return array<string, mixed>
     */
    public static function normalizarPagamento(array $p): array
    {
        return [
            'id' => data_get($p, 'id'),
            'status' => data_get($p, 'status'),
            'billingType' => data_get($p, 'billingType'),
            'value' => data_get($p, 'value'),
            'dueDate' => data_get($p, 'dueDate'),
            'paymentDate' => data_get($p, 'paymentDate') ?? data_get($p, 'confirmedDate') ?? data_get($p, 'clientPaymentDate'),
            'invoiceUrl' => data_get($p, 'invoiceUrl'),
            'bankSlipUrl' => data_get($p, 'bankSlipUrl'),
            'subscription' => data_get($p, 'subscription'),
            'cardBrand' => data_get($p, 'creditCard.creditCardBrand'),
            'cardLast4' => data_get($p, 'creditCard.creditCardNumber'),
        ];
    }

    public function updateCustomer(string $customerId, SaasBillingCustomer $customer): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->post("/customers/{$customerId}", array_filter([
                'name' => $customer->name,
                'email' => $customer->email,
                'cpfCnpj' => $customer->cpfCnpj,
                'mobilePhone' => $customer->phone,
                'postalCode' => $customer->postalCode,
                'addressNumber' => $customer->addressNumber,
            ], fn ($v) => $v !== null));

            return $resp->successful() ? SaasBillingResult::ok($customerId) : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    /**
     * O Asaas avisa cada cobrança também por WhatsApp, SMS e ligação (canais
     * pagos e que o dono não pediu). Desliga esses três em todas as
     * notificações do customer; o e-mail com o link da fatura continua.
     */
    public function disableMessageNotifications(string $customerId): SaasBillingResult
    {
        try {
            $notificacoes = [];
            $offset = 0;
            do {
                $lista = $this->client->request()->get("/customers/{$customerId}/notifications", ['offset' => $offset, 'limit' => 100]);
                if (! $lista->successful()) {
                    return $this->falha($lista);
                }
                $pagina = (array) data_get($lista->json(), 'data', []);
                foreach ($pagina as $n) {
                    if (filled($n['id'] ?? null)) {
                        $notificacoes[] = [
                            'id' => (string) $n['id'],
                            'whatsappEnabledForCustomer' => false,
                            'smsEnabledForCustomer' => false,
                            'phoneCallEnabledForCustomer' => false,
                        ];
                    }
                }
                $offset += count($pagina);
            } while (data_get($lista->json(), 'hasMore') === true && $pagina !== [] && $offset < 1000);

            if ($notificacoes === []) {
                return SaasBillingResult::ok($customerId);
            }

            $resp = $this->client->request()->put('/notifications/batch', [
                'customer' => $customerId,
                'notifications' => $notificacoes,
            ]);

            return $resp->successful() ? SaasBillingResult::ok($customerId) : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function tokenizeCard(string $customerId, array $card, array $holder, string $remoteIp): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->post('/creditCard/tokenizeCreditCard', [
                'customer' => $customerId,
                'creditCard' => $card,
                'creditCardHolderInfo' => $holder,
                'remoteIp' => $remoteIp,
            ]);

            if (! $resp->successful()) {
                return $this->falha($resp);
            }

            $token = (string) data_get($resp->json(), 'creditCardToken');

            return $token === ''
                ? SaasBillingResult::fail('empty_token')
                : SaasBillingResult::ok($token, null, [
                    'brand' => data_get($resp->json(), 'creditCardBrand'),
                    'last4' => substr((string) data_get($resp->json(), 'creditCardNumber'), -4),
                ]);
        } catch (\Throwable $e) {
            // A mensagem da exceção pode ecoar o corpo da requisição: não a repassa.
            return SaasBillingResult::fail('http_exception');
        }
    }

    public function updateSubscriptionCard(string $subscriptionId, string $creditCardToken, string $remoteIp): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->put("/subscriptions/{$subscriptionId}/creditCard", [
                'creditCardToken' => $creditCardToken,
                'remoteIp' => $remoteIp,
            ]);

            return $resp->successful() ? SaasBillingResult::ok($subscriptionId) : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception');
        }
    }

    public function updateSubscriptionBillingType(string $subscriptionId, string $billingType): SaasBillingResult
    {
        try {
            // Vale para as próximas cobranças; as já emitidas mantêm a forma original
            // (não cria nem reemite dívida por causa da troca).
            $resp = $this->client->request()->post("/subscriptions/{$subscriptionId}", [
                'billingType' => $billingType,
                'updatePendingPayments' => false,
            ]);

            return $resp->successful() ? SaasBillingResult::ok($subscriptionId) : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function payWithCard(string $paymentId, array $meio): SaasBillingResult
    {
        try {
            // O provider exige ~60s para operações de cartão; nunca repetir sozinho.
            $resp = $this->client->request()->timeout(60)->post("/payments/{$paymentId}/payWithCreditCard", array_intersect_key(
                $meio,
                array_flip(['creditCardToken', 'creditCard', 'creditCardHolderInfo']),
            ));

            return $resp->successful()
                ? SaasBillingResult::ok($paymentId, (string) data_get($resp->json(), 'status'), ['payment' => self::normalizarPagamento((array) $resp->json())])
                : $this->falha($resp);
        } catch (\Throwable $e) {
            // Timeout aqui é RESULTADO INCERTO: o chamador reconcilia antes de repetir.
            return SaasBillingResult::fail('http_exception');
        }
    }

    public function updatePaymentBillingType(string $paymentId, string $billingType): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->put("/payments/{$paymentId}", ['billingType' => $billingType]);

            return $resp->successful()
                ? SaasBillingResult::ok($paymentId, (string) data_get($resp->json(), 'status'), ['payment' => self::normalizarPagamento((array) $resp->json())])
                : $this->falha($resp);
        } catch (\Throwable $e) {
            // Resultado incerto: quem chama consulta a cobrança antes de decidir.
            return SaasBillingResult::fail('http_exception');
        }
    }

    public function getPixQrCode(string $paymentId): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->get("/payments/{$paymentId}/pixQrCode");

            return $resp->successful()
                ? SaasBillingResult::ok($paymentId, null, [
                    'encodedImage' => data_get($resp->json(), 'encodedImage'),
                    'payload' => data_get($resp->json(), 'payload'),
                    'expirationDate' => data_get($resp->json(), 'expirationDate'),
                ])
                : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function createPayment(string $customerId, int $amountCents, string $dueDate, string $description, string $externalReference): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->post('/payments', [
                'customer' => $customerId,
                'billingType' => 'UNDEFINED',
                'value' => round($amountCents / 100, 2),
                'dueDate' => $dueDate,
                'description' => mb_substr($description, 0, 500),
                'externalReference' => $externalReference,
            ]);

            return $resp->successful()
                ? SaasBillingResult::ok((string) data_get($resp->json(), 'id'), (string) data_get($resp->json(), 'status'), [
                    'payment' => self::normalizarPagamento((array) $resp->json()),
                ])
                : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function findPaymentByExternalReference(string $externalReference): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->get('/payments', ['externalReference' => $externalReference]);
            if (! $resp->successful()) {
                return $this->falha($resp);
            }

            $achada = collect((array) data_get($resp->json(), 'data', []))
                ->first(fn ($p) => ! (bool) data_get($p, 'deleted', false));

            return $achada
                ? SaasBillingResult::ok((string) data_get($achada, 'id'), (string) data_get($achada, 'status'), ['payment' => self::normalizarPagamento((array) $achada)])
                : SaasBillingResult::ok(null, null, ['payment' => null]);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function deletePayment(string $paymentId): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->delete("/payments/{$paymentId}");

            return $resp->successful() ? SaasBillingResult::ok($paymentId, 'DELETED') : $this->falha($resp);
        } catch (\Throwable $e) {
            return SaasBillingResult::fail('http_exception', $e->getMessage());
        }
    }

    public function getBoletoLine(string $paymentId): SaasBillingResult
    {
        try {
            $resp = $this->client->request()->get("/payments/{$paymentId}/identificationField");

            return $resp->successful()
                ? SaasBillingResult::ok($paymentId, null, [
                    'identificationField' => data_get($resp->json(), 'identificationField'),
                    'barCode' => data_get($resp->json(), 'barCode'),
                ])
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
