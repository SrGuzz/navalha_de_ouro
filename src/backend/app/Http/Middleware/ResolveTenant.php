<?php

namespace App\Http\Middleware;

use App\Support\CurrentTenant;
use App\Support\Tenant\TenantHostResolver;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Resolve o tenant pelo subdomínio do Host e registra em CurrentTenant.
 *
 *   navalha.meudominio.com.br → ResolveTenant → Tenant Navalha → CurrentTenant
 *
 * Aplicado APENAS ao grupo de rotas tenant (ver bootstrap/app.php). Rotas de
 * plataforma e webhooks/callbacks ficam em grupos próprios, SEM este middleware
 * — não há allowlist de exceções aqui.
 *
 * As regras Host → tenant ficam em TenantHostResolver (fonte única, também
 * usada pelo manifesto da PWA). Sem subdomínio válido / tenant inexistente →
 * 404; tenant inativo → 403. NUNCA há fallback silencioso. Se o contexto já
 * estiver definido (testes, Jobs), respeita e não sobrescreve.
 */
class ResolveTenant
{
    public function __construct(private readonly TenantHostResolver $hosts) {}

    public function handle(Request $request, Closure $next): Response
    {
        $current = app(CurrentTenant::class);

        if ($current->check()) {
            return $next($request);
        }

        $resolution = $this->hosts->resolve($request->getHost());

        if (! $resolution->ok()) {
            abort($resolution->status, $resolution->message);
        }

        $current->set($resolution->tenant);

        return $next($request);
    }
}
