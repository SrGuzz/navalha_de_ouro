<?php

namespace App\Jobs;

use App\Models\Tenant;
use App\Support\DomainProvisioning\FirebaseAuthorizedDomainsClient;
use App\Support\Platform\PlatformAudit;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Throwable;

/**
 * Autoriza o host da barbearia no Firebase Auth para o SMS de verificação de
 * telefone funcionar lá. Roda depois da ativação e não a bloqueia: se falhar,
 * a barbearia segue ativa e a falha fica na auditoria da plataforma.
 */
class AuthorizeFirebaseDomain implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 6;

    public int $timeout = 60;

    /** @var list<int> */
    public array $backoff = [30, 60, 300, 900, 1800];

    public function __construct(public string $tenantId) {}

    public function handle(FirebaseAuthorizedDomainsClient $firebase): void
    {
        $tenant = Tenant::find($this->tenantId);
        if ($tenant === null || blank($tenant->subdomain) || ! $firebase->configured()) {
            return;
        }

        $host = self::host($tenant);
        $firebase->ensure($host);

        PlatformAudit::log(null, 'tenant_firebase_domain_authorized', 'tenant', $tenant->id, ['host' => $host]);
    }

    public function failed(Throwable $e): void
    {
        PlatformAudit::log(null, 'tenant_firebase_domain_failed', 'tenant', $this->tenantId, [
            'error' => mb_substr($e->getMessage(), 0, 500),
        ]);
    }

    public static function host(Tenant $tenant): string
    {
        return mb_strtolower($tenant->subdomain.'.'.config('tenant.domain'));
    }
}
