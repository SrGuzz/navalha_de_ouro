<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\WhatsApp\WhatsAppWebhookHandler;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * Webhook central da Meta — FORA do ResolveTenant. Não decide nada de negócio
 * aqui: o handshake de verificação fica no verify() e o processamento é
 * delegado ao WhatsAppWebhookHandler, que resolve o tenant a partir do payload.
 */
class WhatsAppWebhookController extends Controller
{
    /**
     * GET: handshake de verificação da Meta (hub.challenge).
     */
    public function verify(Request $request): Response
    {
        $modo = $request->query('hub_mode');
        $token = $request->query('hub_verify_token');
        $challenge = $request->query('hub_challenge');

        if ($modo === 'subscribe' && $token === config('whatsapp.webhook_verify_token')) {
            return response((string) $challenge, 200);
        }

        return response('', 403);
    }

    /**
     * POST: recebe status e mensagens. Responde 200 rápido; erros de
     * processamento não devem fazer a Meta reenviar em loop.
     */
    public function handle(Request $request, WhatsAppWebhookHandler $handler): Response
    {
        $handler->handle($request->all());

        return response('', 200);
    }
}
