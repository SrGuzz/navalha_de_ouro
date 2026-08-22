<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

/**
 * Valida a autenticação do webhook do Asaas ANTES de processar. O Asaas envia o
 * token configurado no header `asaas-access-token`. Fail-closed: sem token
 * configurado, ou token ausente/divergente → 403. O segredo nunca é logado.
 */
class VerifyAsaasWebhook
{
    public function handle(Request $request, Closure $next): Response
    {
        $esperado = config('payments.asaas.webhook_token');

        if (empty($esperado)) {
            Log::warning('Webhook Asaas rejeitado: ASAAS_WEBHOOK_TOKEN não configurado.');

            return response('', 403);
        }

        $recebido = (string) $request->header('asaas-access-token', '');

        if ($recebido === '' || ! hash_equals($esperado, $recebido)) {
            return response('', 403);
        }

        return $next($request);
    }
}
