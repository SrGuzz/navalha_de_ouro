<?php

namespace App\Jobs;

use App\Enums\DomainProvisioningStatus;
use App\Enums\TenantStatus;
use App\Models\Tenant;
use App\Models\TenantDomainProvisioning;
use App\Support\DomainProvisioning\CloudflareDnsClient;
use App\Support\DomainProvisioning\NorthflankClient;
use App\Support\Platform\PlatformAudit;
use App\Support\TenantUrlGenerator;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Middleware\WithoutOverlapping;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Orquestra Northflank + Cloudflare sem bloquear o cadastro. Cada etapa é
 * idempotente; uma nova tentativa continua do estado externo já existente.
 */
class ProvisionTenantDomain implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 18;

    public int $timeout = 90;

    /** @var list<int> */
    public array $backoff = [15, 30, 60, 120, 180, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300];

    public function __construct(public string $tenantId) {}

    /** @return list<WithoutOverlapping> */
    public function middleware(): array
    {
        return [(new WithoutOverlapping('tenant-domain:'.$this->tenantId))->expireAfter(600)];
    }

    public function handle(NorthflankClient $northflank, CloudflareDnsClient $cloudflare): void
    {
        if (! config('domain_provisioning.enabled')) {
            return;
        }

        $tenant = Tenant::find($this->tenantId);
        $provisioning = TenantDomainProvisioning::where('tenant_id', $this->tenantId)->first();
        if ($tenant === null || $provisioning === null || $provisioning->status === DomainProvisioningStatus::Active) {
            return;
        }

        $provisioning->forceFill([
            'attempts' => $provisioning->attempts + 1,
            'started_at' => $provisioning->started_at ?? now(),
            'failed_at' => null,
            'last_error' => null,
        ])->save();

        try {
            $this->stage($provisioning, DomainProvisioningStatus::CreatingSubdomain);
            $subdomain = $northflank->ensureSubdomain((string) $tenant->subdomain);
            $provisioning->forceFill(['northflank_cname_target' => $subdomain['content']])->save();

            $this->stage($provisioning, DomainProvisioningStatus::ConfiguringDns);
            $fqdn = $tenant->subdomain.'.'.config('tenant.domain');
            $recordId = $cloudflare->ensureCname($fqdn, $subdomain['content']);
            $provisioning->forceFill(['cloudflare_record_id' => $recordId])->save();

            $this->stage($provisioning, DomainProvisioningStatus::VerifyingDns);
            $northflank->verify((string) $tenant->subdomain);

            $this->stage($provisioning, DomainProvisioningStatus::AssigningService);
            $northflank->assignService((string) $tenant->subdomain);

            $this->stage($provisioning, DomainProvisioningStatus::WaitingTls);
            $healthUrl = app(TenantUrlGenerator::class)->frontend($tenant, (string) config('domain_provisioning.health_path'));
            try {
                $health = Http::acceptJson()->timeout(12)->get($healthUrl);
            } catch (ConnectionException $e) {
                throw new \RuntimeException('O HTTPS da barbearia ainda não está disponível.', previous: $e);
            }
            if (! $health->successful() || $health->json('status') !== 'ok') {
                throw new \RuntimeException("O health check da barbearia ainda não respondeu corretamente (HTTP {$health->status()}).");
            }

            DB::transaction(function () use ($tenant, $provisioning) {
                $tenant->update(['status' => TenantStatus::Active]);
                $provisioning->forceFill([
                    'status' => DomainProvisioningStatus::Active,
                    'completed_at' => now(),
                    'failed_at' => null,
                    'last_error' => null,
                ])->save();
            });

            PlatformAudit::log(null, 'tenant_domain_activated', 'tenant', $tenant->id, [
                'attempts' => $provisioning->attempts,
                'host' => $fqdn,
            ]);
            SendTenantReadyEmail::dispatch($tenant->id);
            // SMS de verificação (Firebase) só funciona em host autorizado; não bloqueia a ativação.
            AuthorizeFirebaseDomain::dispatch($tenant->id);
        } catch (Throwable $e) {
            // Mensagem operacional sem payloads/tokens dos provedores.
            $provisioning->forceFill(['last_error' => mb_substr($e->getMessage(), 0, 2000)])->save();
            throw $e;
        }
    }

    public function failed(Throwable $e): void
    {
        $provisioning = TenantDomainProvisioning::where('tenant_id', $this->tenantId)->first();
        if ($provisioning === null || $provisioning->status === DomainProvisioningStatus::Active) {
            return;
        }

        $provisioning->forceFill([
            // Guarda onde parou: o acompanhamento público mostra a etapa com problema.
            'failed_stage' => $provisioning->status === DomainProvisioningStatus::Failed
                ? $provisioning->failed_stage
                : $provisioning->status->value,
            'status' => DomainProvisioningStatus::Failed,
            'failed_at' => now(),
            'last_error' => mb_substr($e->getMessage(), 0, 2000),
        ])->save();

        PlatformAudit::log(null, 'tenant_domain_failed', 'tenant', $this->tenantId, [
            'attempts' => $provisioning->attempts,
            'error' => $provisioning->last_error,
        ]);
    }

    private function stage(TenantDomainProvisioning $provisioning, DomainProvisioningStatus $status): void
    {
        $provisioning->forceFill(['status' => $status])->save();
    }
}
