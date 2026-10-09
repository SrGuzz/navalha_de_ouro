<?php

namespace App\Support;

use App\Models\Tenant;

/**
 * Gera URLs de um tenant num único lugar — reutilizável por OAuth, WhatsApp,
 * links de pagamento, e-mails, agendamento e redirects. Evita espalhar
 * "https://{sub}.dominio" pelo projeto.
 *
 * Em desenvolvimento (não-produção com local_subdomain configurado) há um único
 * SPA em app.frontend_url; em produção cada tenant tem seu subdomínio.
 */
class TenantUrlGenerator
{
    public function frontend(Tenant $tenant, string $path = '', array $query = []): string
    {
        $url = rtrim($this->frontendBase($tenant), '/').$path;

        return $query !== [] ? $url.'?'.http_build_query($query) : $url;
    }

    /** URL do site institucional (domínio-base), onde fica o cadastro público. */
    public function corporate(string $path = '', array $query = []): string
    {
        $base = ! app()->environment('production') && filled(config('tenant.local_subdomain'))
            ? (string) config('app.frontend_url')
            : (config('tenant.https', true) ? 'https' : 'http').'://'.config('tenant.domain');
        $url = rtrim($base, '/').$path;

        return $query !== [] ? $url.'?'.http_build_query($query) : $url;
    }

    /** URL do painel da plataforma (app.<domínio>), onde fica o cadastro de barbearias. */
    public function platform(string $path = '', array $query = []): string
    {
        $base = ! app()->environment('production') && filled(config('tenant.local_subdomain'))
            ? (string) config('app.frontend_url')
            : (config('tenant.https', true) ? 'https' : 'http').'://'.config('tenant.platform_host');
        $url = rtrim($base, '/').$path;

        return $query !== [] ? $url.'?'.http_build_query($query) : $url;
    }

    private function frontendBase(Tenant $tenant): string
    {
        // Dev: SPA único (resolvido pelo local_subdomain do ResolveTenant).
        if (! app()->environment('production') && filled(config('tenant.local_subdomain'))) {
            return (string) config('app.frontend_url');
        }

        $scheme = config('tenant.https', true) ? 'https' : 'http';

        return $scheme.'://'.$tenant->subdomain.'.'.config('tenant.domain');
    }
}
