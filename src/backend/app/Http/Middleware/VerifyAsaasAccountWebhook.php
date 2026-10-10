<?php

namespace App\Http\Middleware;

use App\Models\PaymentAccount;
use App\Models\Scopes\TenantScope;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Webhook de uma conta Asaas conectada pelo dono: a URL traz a conta e o header
 * `asaas-access-token` precisa ser o token gerado para ELA na conexão.
 * Fail-closed: conta inexistente, sem token ou token divergente → 403 (sem
 * revelar qual dos casos). O segredo nunca é logado.
 */
class VerifyAsaasAccountWebhook
{
    public function handle(Request $request, Closure $next): Response
    {
        $conta = PaymentAccount::withoutGlobalScope(TenantScope::class)
            ->where('provider', 'asaas')
            ->find((string) $request->route('conta'));

        $esperado = (string) ($conta?->webhook_token ?? '');
        $recebido = (string) $request->header('asaas-access-token', '');

        if ($esperado === '' || $recebido === '' || ! hash_equals($esperado, $recebido)) {
            return response('', 403);
        }

        $request->attributes->set('payment_account', $conta);

        return $next($request);
    }
}
