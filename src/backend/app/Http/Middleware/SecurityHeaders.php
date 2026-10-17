<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Cabeçalhos de segurança para respostas geradas pelo Laravel. O servidor de
 * arquivos estáticos replica o conjunto no Caddyfile do container.
 */
class SecurityHeaders
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', 'DENY');
        $response->headers->set('Referrer-Policy', 'strict-origin-when-cross-origin');
        if ($request->is('api/auth/rede/*', 'admin/rede/*')) {
            $response->headers->set('Referrer-Policy', 'no-referrer');
            $response->headers->set('Cache-Control', 'no-store, private');
            $response->headers->set('X-Robots-Tag', 'noindex, nofollow');
        }
        $response->headers->set('X-Permitted-Cross-Domain-Policies', 'none');
        $response->headers->set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
        $response->headers->set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
        $response->headers->set('Cross-Origin-Resource-Policy', 'same-site');
        $response->headers->set('X-XSS-Protection', '0');

        if ($request->is('api/fotos/*')) {
            // Fotos (cliente/profissional): o FotoController decide o cache — cada
            // troca gera outro endereço e a do cliente só abre com link assinado.
            $response->headers->set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
        } elseif ($request->is('api/*')) {
            $response->headers->set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
            $response->headers->set('Cache-Control', 'no-store, private');
            $response->headers->set('Pragma', 'no-cache');
        } else {
            $response->headers->set('Content-Security-Policy', implode('; ', [
                "default-src 'self'",
                "base-uri 'self'",
                "object-src 'none'",
                "frame-ancestors 'none'",
                "form-action 'self'",
                // maps.googleapis.com: mapa interativo do painel ("Marcar no mapa").
                "script-src 'self' https://www.google.com https://www.gstatic.com https://maps.googleapis.com",
                "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
                "img-src 'self' data: blob: https:",
                "font-src 'self' data: https://fonts.gstatic.com",
                // Firebase (identitytoolkit/securetoken) e o mapa do painel, que busca
                // as imagens por fetch em worker (*.googleapis.com / *.gstatic.com).
                "connect-src 'self' https://*.googleapis.com https://*.gstatic.com https://*.google.com data: blob:",
                'frame-src https://www.google.com https://maps.google.com',
                // PWA: service worker e manifesto só da própria origem; blob: são os
                // workers do mapa vetorial do Google (painel).
                "worker-src 'self' blob:",
                "manifest-src 'self'",
            ]));
        }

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
