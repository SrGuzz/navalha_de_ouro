<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Mantém o painel global fora dos hosts de tenant em produção.
 *
 * A autenticação continua sendo a barreira de segurança principal; este gate
 * também garante a separação de superfície esperada pelo produto:
 * app.dominio = plataforma, <barbearia>.dominio = tenant.
 */
class EnsurePlatformHost
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! app()->environment('production')) {
            return $next($request);
        }

        $expected = strtolower(trim((string) config('tenant.platform_host')));

        if ($expected === '' || strtolower($request->getHost()) !== $expected) {
            abort(404);
        }

        return $next($request);
    }
}
