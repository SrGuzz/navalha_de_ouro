<?php

namespace App\Support\SaasBilling;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * Cliente HTTP de BAIXO NÍVEL da conta Asaas DA PLATAFORMA (billing SaaS).
 * Compartilha só o transporte; a lógica de domínio fica no provider/manager.
 * A API key vem do .env (global) e NUNCA é logada.
 */
class AsaasClient
{
    public function request(): PendingRequest
    {
        $env = config('saas_billing.asaas.environment', 'sandbox');
        $baseUrl = config('saas_billing.asaas.base_url') ?: ($env === 'production'
            ? 'https://api.asaas.com/v3'
            : 'https://sandbox.asaas.com/api/v3');

        $apiKey = config('saas_billing.asaas.api_key');
        if (empty($apiKey)) {
            throw new SaasBillingNotConfiguredException('Billing SaaS sem credencial (SAAS_BILLING_ASAAS_API_KEY).');
        }

        // Timeout curto e explícito: jobs/locks são dimensionados a partir dele
        // (ver config/saas_billing.php). Resultado incerto é reconciliado depois.
        return Http::baseUrl($baseUrl)->asJson()
            ->connectTimeout((int) config('saas_billing.http.connect_timeout', 5))
            ->timeout((int) config('saas_billing.http.timeout', 20))
            ->withHeaders(['access_token' => $apiKey]);
    }
}
