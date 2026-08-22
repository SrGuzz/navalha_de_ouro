<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\SaasBilling\AsaasSaasWebhookHandler;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * Webhook do BILLING SaaS (conta Asaas da plataforma) — FORA do ResolveTenant.
 * Enxuto: delega ao handler, que resolve a entidade e trata idempotência.
 * Separado do webhook de pagamentos das barbearias.
 */
class SaasBillingWebhookController extends Controller
{
    public function asaas(Request $request, AsaasSaasWebhookHandler $handler): Response
    {
        $handler->handle($request->all());

        return response('', 200);
    }
}
