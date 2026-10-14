<?php

namespace App\Http\Middleware;

use App\Models\Cliente;
use App\Models\User;
use App\Support\CurrentTenant;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Barreira do grupo tenant: um token autenticado só vale aqui se for da equipe
 * (User ativo, não admin da plataforma) ou um cliente DESTE tenant. Qualquer
 * outro tipo de conta — inclusive um tipo novo que venha a usar o Sanctum —
 * recebe 401 antes de chegar às rotas, que tratam "não é Cliente" como equipe.
 * Sem token, a requisição segue anônima como antes.
 */
class EnsureTenantPrincipal
{
    public function handle(Request $request, Closure $next): Response
    {
        $principal = $request->user('sanctum');

        if ($principal !== null && ! $this->permitido($principal)) {
            return response()->json(['message' => 'Sua sessão não vale para esta barbearia. Entre de novo.'], 401);
        }

        return $next($request);
    }

    private function permitido(mixed $principal): bool
    {
        $tenantId = app(CurrentTenant::class)->id();

        return match (true) {
            $principal instanceof User => ! $principal->isPlatformAdmin()
                && $principal->tenant_id === $tenantId
                && $principal->disabled_at === null,
            $principal instanceof Cliente => $principal->tenant_id === $tenantId,
            default => false,
        };
    }
}
