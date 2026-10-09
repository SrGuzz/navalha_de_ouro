<?php

namespace App\Console\Commands;

use App\Enums\TenantStatus;
use App\Jobs\AuthorizeFirebaseDomain;
use App\Models\Tenant;
use App\Support\DomainProvisioning\FirebaseAuthorizedDomainsClient;
use Illuminate\Console\Command;

/**
 * Backfill: inclui no Firebase Auth o host das barbearias que já existiam antes
 * da automação (o provisionamento faz isso sozinho para as novas). Idempotente;
 * não é agendado.
 */
class AuthorizeFirebaseDomains extends Command
{
    protected $signature = 'firebase:authorize-domains {--tenant= : id de uma barbearia específica}';

    protected $description = 'Inclui o endereço das barbearias ativas nos domínios autorizados do Firebase Auth.';

    public function handle(FirebaseAuthorizedDomainsClient $firebase): int
    {
        if (! $firebase->configured()) {
            $this->error('FIREBASE_ADMIN_CREDENTIALS não configurado; nada foi feito.');

            return self::FAILURE;
        }

        $tenants = Tenant::query()
            ->where('status', TenantStatus::Active)
            ->where('is_system', false)
            ->whereNotNull('subdomain')
            ->when($this->option('tenant'), fn ($q, $id) => $q->whereKey($id))
            ->get();

        $falhas = 0;
        foreach ($tenants as $tenant) {
            $host = AuthorizeFirebaseDomain::host($tenant);
            try {
                $firebase->ensure($host);
                $this->line("ok  {$host}");
            } catch (\Throwable $e) {
                $falhas++;
                // Só a mensagem operacional (sem token nem payload do Google).
                $this->warn("erro {$host}: {$e->getMessage()}");
            }
        }

        $this->info("Barbearias: {$tenants->count()}. Falhas: {$falhas}.");

        return $falhas > 0 ? self::FAILURE : self::SUCCESS;
    }
}
