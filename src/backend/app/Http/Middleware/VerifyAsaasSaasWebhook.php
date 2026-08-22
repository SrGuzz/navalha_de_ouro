<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

/**
 * Autentica o webhook de BILLING SaaS (conta Asaas da plataforma) pelo header
 * asaas-access-token. Fail-closed. Segredo nunca logado. Separado do webhook de
 * pagamentos das barbearias.
 */
class VerifyAsaasSaasWebhook
{
    public function handle(Request $request, Closure $next): Response
    {
        $esperado = config('saas_billing.asaas.webhook_token');

        if (empty($esperado)) {
            Log::warning('Webhook billing SaaS rejeitado: SAAS_BILLING_ASAAS_WEBHOOK_TOKEN não configurado.');

            return response('', 403);
        }

        $recebido = (string) $request->header('asaas-access-token', '');
        if ($recebido === '' || ! hash_equals($esperado, $recebido)) {
            return response('', 403);
        }

        return $next($request);
    }
}
