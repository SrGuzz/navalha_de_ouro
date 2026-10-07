<?php

namespace App\Http\Controllers\Api\Platform;

use App\Enums\DomainProvisioningStatus;
use App\Enums\TenantStatus;
use App\Http\Controllers\Controller;
use App\Jobs\ProvisionTenantDomain;
use App\Models\Tenant;
use App\Models\TenantDomainProvisioning;
use App\Support\DomainProvisioning\ProvisioningTracking;
use App\Support\Platform\PlatformAudit;
use App\Support\Platform\TenantProvisioningService;
use App\Support\SaasBilling\UsageLimitManager;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Gestão de tenants pela plataforma. Sem exclusão física — ciclo de vida por
 * status. Listagem PAGINADA com filtros no servidor (nunca Tenant::all() em tela).
 */
class TenantController extends Controller
{
    public function index(Request $request)
    {
        $perPage = min((int) $request->integer('perPage', 20), 100);

        // Filtros no servidor. O filtro por status de assinatura usa join com a
        // vigente (whereHas evita carregar coleção). Tenants de sistema ficam ocultos.
        $query = Tenant::query()
            ->with('domainProvisioning')
            ->where('is_system', false)
            ->when($request->filled('busca'), function ($q) use ($request) {
                $termo = '%'.$request->string('busca').'%';
                $q->where(fn ($w) => $w->where('nome', 'like', $termo)->orWhere('subdomain', 'like', $termo));
            })
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('planoId'), fn ($q) => $q->where('saas_plan_id', $request->string('planoId')))
            ->when($request->filled('subscriptionStatus'), function ($q) use ($request) {
                $q->whereHas('saasSubscriptions', fn ($s) => $s->whereNull('ended_at')
                    ->where('status', $request->string('subscriptionStatus')));
            })
            ->orderBy('nome');

        $page = $query->paginate($perPage)->through(fn (Tenant $t) => $this->resumo($t));

        return response()->json($page);
    }

    public function show(Tenant $tenant)
    {
        $tenant->loadMissing('domainProvisioning');
        $sub = $tenant->currentSaasSubscription();

        return response()->json([
            ...$this->resumo($tenant),
            'databaseStrategy' => $tenant->database_strategy->value,
            'onlinePaymentEnabled' => (bool) $tenant->online_payment_enabled,
            'subscription' => $sub ? [
                'id' => $sub->id,
                'status' => $sub->status->value,
                'saasPlanId' => $sub->saas_plan_id,
                'trialEndsAt' => $sub->trial_ends_at?->toIso8601String(),
                'currentPeriodEnd' => $sub->current_period_end?->toIso8601String(),
                'gracePeriodEndsAt' => $sub->grace_period_ends_at?->toIso8601String(),
                'cancelledAt' => $sub->cancelled_at?->toIso8601String(),
            ] : null,
            // Uso x limite — via contexto explícito do tenant (não desliga scope global).
            'usage' => [
                'users' => UsageLimitManager::for($tenant)->usage('users'),
                'barbers' => UsageLimitManager::for($tenant)->usage('barbers'),
                'clients' => UsageLimitManager::for($tenant)->usage('clients'),
                'whatsapp_messages' => UsageLimitManager::for($tenant)->usage('whatsapp_messages'),
            ],
        ]);
    }

    public function store(Request $request, TenantProvisioningService $provisioning)
    {
        $data = $request->validate([
            'id' => ['required', 'string', 'max:60', Rule::unique('tenants', 'id')],
            'nome' => ['required', 'string', 'min:3', 'max:120'],
            'subdomain' => ['required', 'string', 'max:60', 'regex:/^[a-z0-9-]+$/', Rule::unique('tenants', 'subdomain')],
            'slug' => ['nullable', 'string', 'max:60'],
            'timezone' => ['nullable', 'string', 'max:60'],
            'saasPlanId' => ['nullable', 'string', Rule::exists('saas_plans', 'id')],
        ], [
            'subdomain.regex' => 'Subdomínio deve conter apenas letras minúsculas, números e hífen.',
        ]);

        // Criação centralizada (a mesma do onboarding público).
        $tenant = $provisioning->provision($data)->tenant;

        PlatformAudit::log($request->user()->id, 'tenant_created', 'tenant', $tenant->id, ['nome' => $tenant->nome]);

        return response()->json($this->resumo($tenant), 201);
    }

    public function update(Request $request, Tenant $tenant)
    {
        $data = $request->validate([
            'nome' => ['sometimes', 'string', 'min:3', 'max:120'],
            'timezone' => ['sometimes', 'string', 'max:60'],
            'subdomain' => ['sometimes', 'string', 'max:60', 'regex:/^[a-z0-9-]+$/', Rule::unique('tenants', 'subdomain')->ignore($tenant->id)],
        ]);

        $tenant->update(array_filter([
            'nome' => $data['nome'] ?? null,
            'timezone' => $data['timezone'] ?? null,
            'subdomain' => $data['subdomain'] ?? null,
        ], fn ($v) => $v !== null));

        PlatformAudit::log($request->user()->id, 'tenant_updated', 'tenant', $tenant->id);

        return response()->json($this->resumo($tenant->fresh()));
    }

    public function activate(Request $request, Tenant $tenant)
    {
        if ($tenant->domainProvisioning !== null
            && $tenant->domainProvisioning->status !== DomainProvisioningStatus::Active) {
            return response()->json(['message' => 'O domínio precisa ser provisionado antes de ativar a barbearia.'], 422);
        }

        $tenant->update(['status' => TenantStatus::Active]);
        PlatformAudit::log($request->user()->id, 'tenant_activated', 'tenant', $tenant->id);

        return response()->json($this->resumo($tenant->fresh()));
    }

    public function retryProvisioning(Request $request, Tenant $tenant)
    {
        abort_unless(config('domain_provisioning.enabled'), 409, 'Provisionamento automático não está habilitado.');

        $provisioning = $tenant->domainProvisioning;

        // Barbearia criada com a automação desligada (sem registro): abre o
        // provisionamento agora. Não tira a barbearia do ar — o job é
        // idempotente e só confirma o que já existir no Northflank/Cloudflare.
        if ($provisioning === null) {
            $token = Str::random(64);
            TenantDomainProvisioning::create([
                'tenant_id' => $tenant->id,
                'public_token_hash' => hash('sha256', $token),
            ]);
            ProvisionTenantDomain::dispatch($tenant->id);
            app(ProvisioningTracking::class)->enviarParaDono($tenant, $token);
            PlatformAudit::log($request->user()->id, 'tenant_domain_started', 'tenant', $tenant->id);

            return response()->json($this->resumo($tenant->fresh()->load('domainProvisioning')), 202);
        }

        abort_if($provisioning->status === DomainProvisioningStatus::Active, 409, 'O domínio já está ativo.');

        $provisioning->forceFill([
            'status' => DomainProvisioningStatus::Queued,
            'failed_stage' => null,
            'last_error' => null,
            'failed_at' => null,
        ])->save();
        $tenant->update(['status' => TenantStatus::Inactive]);

        ProvisionTenantDomain::dispatch($tenant->id);
        PlatformAudit::log($request->user()->id, 'tenant_domain_retried', 'tenant', $tenant->id);

        return response()->json($this->resumo($tenant->fresh()->load('domainProvisioning')), 202);
    }

    public function suspend(Request $request, Tenant $tenant)
    {
        $motivo = $request->validate(['motivo' => ['nullable', 'string', 'max:500']])['motivo'] ?? null;

        $tenant->update(['status' => TenantStatus::Suspended]);
        PlatformAudit::log($request->user()->id, 'tenant_suspended', 'tenant', $tenant->id, array_filter(['motivo' => $motivo]));

        return response()->json($this->resumo($tenant->fresh()));
    }

    /**
     * @return array<string, mixed>
     */
    private function resumo(Tenant $tenant): array
    {
        $tenant->loadMissing('domainProvisioning');
        $provisioning = $tenant->domainProvisioning;

        return [
            'id' => $tenant->id,
            'nome' => $tenant->nome,
            'slug' => $tenant->slug,
            'subdomain' => $tenant->subdomain,
            'status' => $tenant->status->value,
            'timezone' => $tenant->timezone,
            'whatsappMode' => $tenant->whatsapp_mode->value,
            'saasPlanId' => $tenant->saas_plan_id,
            'criadoEm' => $tenant->created_at?->toIso8601String(),
            'domainProvisioning' => $provisioning ? [
                'status' => $provisioning->status->value,
                'statusLabel' => $provisioning->status->label(),
                'attempts' => $provisioning->attempts,
                'lastError' => $provisioning->last_error,
                'startedAt' => $provisioning->started_at?->toIso8601String(),
                'completedAt' => $provisioning->completed_at?->toIso8601String(),
                'failedAt' => $provisioning->failed_at?->toIso8601String(),
                'notificationSentAt' => $provisioning->notification_sent_at?->toIso8601String(),
            ] : null,
        ];
    }
}
