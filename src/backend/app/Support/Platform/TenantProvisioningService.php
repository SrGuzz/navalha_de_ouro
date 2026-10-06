<?php

namespace App\Support\Platform;

use App\Enums\TenantStatus;
use App\Enums\WhatsAppMode;
use App\Events\TenantProvisioned;
use App\Jobs\ProvisionTenantDomain;
use App\Models\SaasPlan;
use App\Models\Tenant;
use App\Models\TenantDomainProvisioning;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\DomainProvisioning\ProvisioningTracking;
use App\Support\Expediente;
use App\Support\SaasBilling\SaasBillingManager;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Role;

/**
 * Ponto ÚNICO de criação de tenant — painel admin (Fase G) e onboarding público
 * (Fase H) convergem aqui. Provisionamento ATÔMICO e LOCAL (Tenant + owner +
 * assinatura inicial + defaults numa transação). NÃO faz chamadas externas
 * (Asaas): a cobrança segue o SaaS Billing; no trial nada é cobrado. Efeitos
 * colaterais (welcome/analytics) só APÓS o commit, via evento TenantProvisioned.
 */
class TenantProvisioningService
{
    public function __construct(private readonly SaasBillingManager $billing) {}

    /**
     * @param  array<string, mixed>  $data
     */
    public function provision(array $data): ProvisionResult
    {
        $result = DB::transaction(function () use ($data) {
            $provisionDomain = (bool) config('domain_provisioning.enabled');
            $tenant = Tenant::create([
                'id' => $data['id'],
                'nome' => $data['nome'],
                'subdomain' => $data['subdomain'],
                'slug' => $data['slug'] ?? $data['subdomain'],
                'timezone' => $data['timezone'] ?? config('tenant.timezone'),
                // Sem domínio válido o tenant ainda não pode operar. O Job só
                // ativa depois de DNS, TLS e health check concluírem.
                'status' => $provisionDomain ? TenantStatus::Inactive : TenantStatus::Active,
                'whatsapp_mode' => WhatsAppMode::Platform,  // item 27: conta central por padrão
                'online_payment_enabled' => false,          // item 28: pagamentos off no início
                'saas_plan_id' => $data['saasPlanId'] ?? null,
                'horarios' => Expediente::horariosPadrao(),
                'accepted_terms_at' => $data['terms']['acceptedAt'] ?? null,
                'terms_version' => $data['terms']['termsVersion'] ?? null,
                'privacy_version' => $data['terms']['privacyVersion'] ?? null,
                'onboarding_completed_at' => empty($data['owner']) ? null : now(),
            ]);

            $owner = empty($data['owner']) ? null : $this->criarProprietario($tenant, $data['owner']);

            // Assinatura inicial LOCAL (trial/free) — sem cobrança remota no cadastro.
            if (! empty($data['saasPlanId']) && ($plan = SaasPlan::find($data['saasPlanId']))) {
                $this->billing->startInitialSubscription($tenant, $plan);
            }

            $publicToken = null;
            if ($provisionDomain) {
                $publicToken = Str::random(64);
                TenantDomainProvisioning::create([
                    'tenant_id' => $tenant->id,
                    'public_token_hash' => hash('sha256', $publicToken),
                ]);
            }

            return new ProvisionResult($tenant->fresh(), $owner, $publicToken);
        });

        // Fora da transação (pós-commit): dispara efeitos colaterais.
        TenantProvisioned::dispatch($result->tenant->id);
        if ($result->provisioningToken !== null) {
            ProvisionTenantDomain::dispatch($result->tenant->id);
            // Único momento em que o token existe em claro: manda o link ao dono.
            app(ProvisioningTracking::class)->enviarParaDono($result->tenant, $result->provisioningToken);
        }

        return $result;
    }

    /**
     * @param  array<string, mixed>  $owner
     */
    private function criarProprietario(Tenant $tenant, array $owner): User
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($owner) {
            Role::findOrCreate('dono', 'web'); // garante o papel

            $user = User::create([
                'name' => $owner['nome'],
                'email' => mb_strtolower(trim($owner['email'])),
                'telefone' => $owner['telefone'] ?? null,
                'password' => $owner['password'], // cast hashed
            ]);

            if (! empty($owner['telefoneVerificadoEm'])) {
                $user->forceFill(['telefone_verificado_em' => $owner['telefoneVerificadoEm']])->saveQuietly();
            }
            if (! empty($owner['emailVerificadoEm'])) {
                $user->forceFill(['email_verified_at' => $owner['emailVerificadoEm']])->saveQuietly();
            }

            $user->syncRoles(['dono']);

            return $user;
        });
    }
}
