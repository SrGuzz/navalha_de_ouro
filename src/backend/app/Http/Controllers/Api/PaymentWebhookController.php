<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\Payments\AsaasWebhookHandler;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * Webhook de pagamentos — FORA do ResolveTenant. Enxuto: só delega ao handler,
 * que resolve o tenant pelo pagamento e trata idempotência/concorrência.
 */
class PaymentWebhookController extends Controller
{
    public function asaas(Request $request, AsaasWebhookHandler $handler): Response
    {
        $handler->handle($request->all());

        // 200 rápido: o Asaas reenvia em caso de erro/timeout.
        return response('', 200);
    }

    /** Webhook da conta conectada pelo dono (conta já validada pelo middleware). */
    public function asaasConta(Request $request, AsaasWebhookHandler $handler): Response
    {
        $handler->handle($request->all(), $request->attributes->get('payment_account'));

        return response('', 200);
    }
}
