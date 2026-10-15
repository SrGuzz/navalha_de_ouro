<?php

namespace App\Support\Platform;

use App\Enums\SaasBillingType;
use App\Enums\TenantStatus;
use App\Enums\WhatsAppMode;
use App\Events\TenantProvisioned;
use App\Jobs\PrepareSaasRecurrence;
use App\Jobs\ProvisionTenantDomain;
use App\Models\SaasPlan;
use App\Models\Tenant;
use App\Models\TenantDomainProvisioning;
use App\Models\User;
use App\Support\Auth\PasswordResetService;
use App\Support\CurrentTenant;
use App\Support\DomainProvisioning\ProvisioningTracking;
use App\Support\Expediente;
use App\Support\SaasBilling\SaasBillingManager;
use App\Support\WhatsApp\PhoneNumber;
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
        // Trava do nome: o subdomínio não pode estar sendo pego por uma rede agora.
        $result = SubdomainValidator::reservar((string) $data['subdomain'], fn () => DB::transaction(function () use ($data) {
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
                // Perfil zerado: o dono define os dias de funcionamento.
                'horarios' => Expediente::horariosFechados(),
                'accepted_terms_at' => $data['terms']['acceptedAt'] ?? null,
                'terms_version' => $data['terms']['termsVersion'] ?? null,
                'privacy_version' => $data['terms']['privacyVersion'] ?? null,
                // Concluído = o dono já tem acesso. Dono convidado pela plataforma
                // só conclui ao definir a senha pelo link do convite.
                'onboarding_completed_at' => empty($data['owner']) || ! empty($data['owner']['convite']) ? null : now(),
            ]);

            $owner = empty($data['owner']) ? null : $this->criarProprietario($tenant, $data['owner']);

            // Assinatura inicial LOCAL (trial/free). A recorrência no Asaas é
            // criada pós-commit, pela fila (PrepareSaasRecurrence) — sem cobrança
            // imediata: com trial, o 1º vencimento é o fim do trial.
            $planoPago = false;
            if (! empty($data['saasPlanId']) && ($plan = SaasPlan::find($data['saasPlanId']))) {
                $this->billing->startInitialSubscription($tenant, $plan, semTeste: (bool) ($data['semTeste'] ?? false));
                $planoPago = (float) $plan->preco > 0;
            }
            if ($planoPago) {
                $this->criarPerfilCobranca($tenant, $data);
            }

            $publicToken = null;
            if ($provisionDomain) {
                $publicToken = Str::random(64);
                TenantDomainProvisioning::create([
                    'tenant_id' => $tenant->id,
                    'public_token_hash' => hash('sha256', $publicToken),
                ]);
            }

            return [new ProvisionResult($tenant->fresh(), $owner, $publicToken), $planoPago];
        }));
        [$result, $planoPago] = $result;

        // Fora da transação (pós-commit): dispara efeitos colaterais.
        TenantProvisioned::dispatch($result->tenant->id);
        if ($planoPago) {
            PrepareSaasRecurrence::dispatch($result->tenant->id);
        }
        if ($result->provisioningToken !== null) {
            ProvisionTenantDomain::dispatch($result->tenant->id);
            // Único momento em que o token existe em claro: manda o link ao dono.
            app(ProvisioningTracking::class)->enviarParaDono($result->tenant, $result->provisioningToken);
        } elseif ($result->owner !== null && ! empty($data['owner']['convite'])) {
            // Endereço já no ar: o convite para definir a senha sai agora. Com o
            // provisionamento, sai quando o domínio fica pronto (SendTenantReadyEmail).
            app(PasswordResetService::class)->enviarConvite($result->tenant, $result->owner, dono: true);
        }

        return $result;
    }

    /**
     * Preferência de pagamento e responsável pela mensalidade (dados do dono).
     * Cartão nunca chega aqui: é cadastrado no painel, com consentimento.
     *
     * @param  array<string, mixed>  $data
     */
    private function criarPerfilCobranca(Tenant $tenant, array $data): void
    {
        $tipo = SaasBillingType::tryFrom((string) data_get($data, 'billing.type'));
        $perfil = $this->billing->perfil($tenant);
        $perfil->update(array_filter([
            // Cartão ainda sem cadastro: a recorrência nasce aceitando qualquer forma.
            'billing_type' => $tipo ?? SaasBillingType::Pix,
            'billing_name' => data_get($data, 'owner.nome'),
            'billing_email' => filled(data_get($data, 'owner.email')) ? mb_strtolower(trim((string) data_get($data, 'owner.email'))) : null,
            'billing_phone' => filled(data_get($data, 'owner.telefone')) ? PhoneNumber::nationalDigits((string) data_get($data, 'owner.telefone')) : null,
            'billing_cpf_cnpj' => data_get($data, 'billing.document'),
        ], fn ($v) => $v !== null));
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
