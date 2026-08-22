<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Cabeçalhos de segurança para as respostas da API (JSON). CSP fica no host do
 * SPA (Nginx) — aqui não faz sentido e poderia quebrar clientes legítimos.
 * HSTS só sai em conexão segura, para não travar o dev em HTTP.
 */
class SecurityHeaders
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', 'DENY');
        $response->headers->set('Referrer-Policy', 'strict-origin-when-cross-origin');
        $response->headers->set('X-Permitted-Cross-Domain-Policies', 'none');

        // HSTS: só quando a requisição chegou por HTTPS (respeita X-Forwarded-Proto
        // via trusted proxies). 1 ano + subdomínios — cobre *.hml/prod.
        if ($request->isSecure()) {
            $response->headers->set(
                'Strict-Transport-Security',
                'max-age=31536000; includeSubDomains'
            );
        }

        return $response;
    }
}
