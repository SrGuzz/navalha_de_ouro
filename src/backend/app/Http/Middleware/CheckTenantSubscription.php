<?php

namespace App\Http\Middleware;

use App\Support\CurrentTenant;
use App\Support\SaasBilling\SubscriptionGate;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Gate central de acesso por assinatura. Roda após o ResolveTenant. Não espalha
 * `if status !== active` pelos controllers: decide num só lugar (SubscriptionGate).
 * Sem assinatura → libera (tenant não onboardado no billing). Bloqueado →
 * mantém abertas as rotas essenciais para o tenant se regularizar (billing/auth).
 */
class CheckTenantSubscription
{
    public function handle(Request $request, Closure $next): Response
    {
        $tenant = app(CurrentTenant::class)->get();

        if ($tenant === null || SubscriptionGate::for($tenant)->allowsPlatformAccess()) {
            return $next($request);
        }

        if ($this->rotaEssencial($request)) {
            return $next($request);
        }

        return response()->json([
            'message' => 'Assinatura inativa. Regularize o pagamento para voltar a usar a plataforma.',
            'code' => 'subscription_inactive',
        ], 403);
    }

    /** Rotas que continuam acessíveis mesmo com assinatura suspensa. */
    private function rotaEssencial(Request $request): bool
    {
        return $request->is(
            'api/billing',
            'api/billing/*',
            'api/auth/*',   // login/logout/me (admin e cliente) — inclui logout
        );
    }
}
