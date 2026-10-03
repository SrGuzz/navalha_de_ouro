<?php

namespace App\Support\Tenant;

use App\Models\Tenant;

/**
 * Fonte única das regras Host → tenant. Usada pelo middleware ResolveTenant
 * (rotas /api do tenant) e por quem precisa saber o contexto do Host fora do
 * grupo tenant (ex.: o manifesto da PWA). Mantém exatamente as regras de
 * isolamento: subdomínio relativo a config('tenant.domain'); fora de produção,
 * Host sem subdomínio cai no subdomínio local explícito; tenant inexistente →
 * 404; tenant que não pode operar → 403. Nunca há fallback silencioso.
 */
class TenantHostResolver
{
    /**
     * Classifica o Host: site institucional, painel da plataforma ou barbearia.
     * Não consulta o banco.
     */
    public function context(string $host): HostContext
    {
        $host = $this->normalize($host);
        $base = $this->normalize((string) config('tenant.domain'));
        $platform = $this->normalize((string) config('tenant.platform_host'));

        if ($base !== '' && ($host === $base || $host === 'www.'.$base)) {
            return HostContext::Corporate;
        }

        if ($platform !== '' && $host === $platform) {
            return HostContext::Platform;
        }

        return HostContext::Tenant;
    }

    /**
     * O Host tem um subdomínio real sob o domínio-base? (false = localhost/IP,
     * que fora de produção usa o subdomínio de desenvolvimento.)
     */
    public function hasRealSubdomain(string $host): bool
    {
        $base = $this->normalize((string) config('tenant.domain'));

        return $base !== '' && str_ends_with($this->normalize($host), '.'.$base);
    }

    /**
     * Subdomínio relativo ao domínio-base. Em ambientes NÃO-produção, o Host sem
     * subdomínio (localhost/IP) cai no subdomínio de desenvolvimento explícito.
     * Em produção NÃO há esse fallback: retorna null.
     */
    public function subdomain(string $host): ?string
    {
        $host = $this->normalize($host);
        $base = $this->normalize((string) config('tenant.domain'));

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

    /** Tenant operante do Host, ou o motivo (404/403) para não haver um. */
    public function resolve(string $host): TenantResolution
    {
        $subdomain = $this->subdomain($host);

        if ($subdomain === null) {
            return TenantResolution::failed(404, 'Tenant não identificado no endereço.');
        }

        $tenant = Tenant::where('subdomain', $subdomain)->first();

        if ($tenant === null) {
            return TenantResolution::failed(404, 'Barbearia não encontrada.');
        }

        if (! $tenant->status->podeOperar()) {
            return TenantResolution::failed(403, 'Esta barbearia está indisponível no momento.');
        }

        return TenantResolution::found($tenant);
    }

    private function normalize(string $host): string
    {
        return rtrim(strtolower(trim($host)), '.');
    }
}
