<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

/**
 * Valida a assinatura `X-Hub-Signature-256` do webhook da Meta ANTES de qualquer
 * processamento. Fail-closed: sem App Secret, sem assinatura ou assinatura
 * inválida → 403 e nada é processado. Só cuida de criptografia — o tratamento
 * das mensagens fica no WhatsAppWebhookHandler.
 */
class VerifyWhatsAppSignature
{
    public function handle(Request $request, Closure $next): Response
    {
        $secret = config('whatsapp.app_secret');

        // Sem segredo configurado não há como validar → rejeita (fail-closed).
        if (empty($secret)) {
            Log::warning('Webhook WhatsApp rejeitado: META_APP_SECRET não configurado.');

            return response('', 403);
        }

        $assinaturaRecebida = (string) $request->header('X-Hub-Signature-256', '');
        if ($assinaturaRecebida === '') {
            return response('', 403);
        }

        // HMAC SHA-256 sobre o corpo RAW original (não sobre o array já parseado).
        $esperada = 'sha256='.hash_hmac('sha256', $request->getContent(), $secret);

        // Comparação em tempo constante (evita timing attack). O segredo nunca é logado.
        if (! hash_equals($esperada, $assinaturaRecebida)) {
            return response('', 403);
        }

        return $next($request);
    }
}
