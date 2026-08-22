<?php

namespace App\Http\Middleware;

use App\Enums\TenantStatus;
use App\Models\Tenant;
use App\Support\CurrentTenant;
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
 * Sem subdomínio válido / tenant inexistente → 404; tenant inativo → 403.
 * NUNCA há fallback silencioso. Se o contexto já estiver definido (testes,
 * Jobs), respeita e não sobrescreve.
 */
class ResolveTenant
{
    public function handle(Request $request, Closure $next): Response
    {
        $current = app(CurrentTenant::class);

        if ($current->check()) {
            return $next($request);
        }

        $subdomain = $this->extrairSubdomain($request->getHost());

        if ($subdomain === null) {
            abort(404, 'Tenant não identificado no endereço.');
        }

        $tenant = Tenant::where('subdomain', $subdomain)->first();

        if ($tenant === null) {
            abort(404, 'Barbearia não encontrada.');
        }

        if (! $tenant->status->podeOperar()) {
            abort(403, 'Esta barbearia está indisponível no momento.');
        }

        $current->set($tenant);

        return $next($request);
    }

    /**
     * Subdomínio relativo ao domínio-base (config('tenant.domain')). Em ambientes
     * NÃO-produção, o Host sem subdomínio (localhost/IP) cai no subdomínio de
     * desenvolvimento explícito. Em produção NÃO há esse fallback: falha.
     */
    private function extrairSubdomain(string $host): ?string
    {
        $host = strtolower($host);
        $base = strtolower((string) config('tenant.domain'));

        if ($base !== '' && str_ends_with($host, '.'.$base)) {
            $label = explode('.', substr($host, 0, -(strlen($base) + 1)))[0];

            return $label !== '' ? $label : null;
        }

        if (! app()->environment('production')) {
            $local = trim((string) config('tenant.local_subdomain'));

            return $local !== '' ? $local : null;
        }

        return null;
    }
}
