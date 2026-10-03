<?php

namespace Tests\Feature;

use App\Enums\SaasSubscriptionStatus;
use App\Enums\UserType;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Fase F — billing global do Super Admin (item 24): só com autorização, e toda
 * ação administrativa é auditável.
 */
class SaasBillingAdminTest extends TestCase
{
    use RefreshDatabase;

    private function platformAdmin(): User
    {
        $admin = new User;
        $admin->forceFill([
            'name' => 'Super Admin', 'email' => 'admin@plataforma.com',
            'password' => 'senha1234', 'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $admin->saveQuietly();

        return $admin;
    }

    private function plano(): SaasPlan
    {
        return SaasPlan::create([
            'nome' => 'Start', 'slug' => 'start-'.uniqid(), 'preco' => '0.00', 'billing_interval' => 'monthly',
            'trial_days' => 0, 'allow_custom_whatsapp' => false, 'allow_online_payments' => false, 'features' => [], 'ativo' => true,
        ]);
    }

    public function test_super_admin_lista_billing_global(): void
    {
        Sanctum::actingAs($this->platformAdmin());
        app(CurrentTenant::class)->forget();

        $this->getJson('/api/platform/saas-subscriptions')->assertOk();
        $this->getJson('/api/platform/saas-subscriptions/delinquentes')->assertOk();
    }

    public function test_super_admin_altera_plano_administrativamente_e_audita(): void
    {
        Sanctum::actingAs($admin = $this->platformAdmin());
        app(CurrentTenant::class)->forget();
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        $plano = $this->plano();

        $this->postJson("/api/platform/tenants/{$tenantB->id}/subscription", ['saasPlanId' => $plano->id])
            ->assertOk()
            ->assertJsonPath('status', SaasSubscriptionStatus::Active->value);

        $this->assertDatabaseHas('saas_subscriptions', ['tenant_id' => $tenantB->id, 'saas_plan_id' => $plano->id]);
        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'tenant_id' => $tenantB->id, 'event' => 'subscription_created', 'actor_type' => 'platform_admin', 'actor_id' => $admin->id,
        ]);
    }

    public function test_super_admin_suspende_e_reativa(): void
    {
        Sanctum::actingAs($this->platformAdmin());
        app(CurrentTenant::class)->forget();
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        SaasSubscription::create([
            'tenant_id' => $tenantB->id, 'saas_plan_id' => $this->plano()->id,
            'status' => SaasSubscriptionStatus::Active, 'current_period_end' => now()->addMonth(),
        ]);

        $this->postJson("/api/platform/tenants/{$tenantB->id}/subscription/suspend")
            ->assertOk()->assertJsonPath('status', SaasSubscriptionStatus::Suspended->value);

        $this->postJson("/api/platform/tenants/{$tenantB->id}/subscription/reactivate")
            ->assertOk()->assertJsonPath('status', SaasSubscriptionStatus::Active->value);
    }

    public function test_super_admin_marca_plano_como_sob_consulta(): void
    {
        Sanctum::actingAs($this->platformAdmin());
        $plano = $this->plano();

        $this->patchJson("/api/platform/saas-plans/{$plano->id}", [
            'nome' => 'Rede', 'preco' => 899, 'priceOnRequest' => true, 'billingInterval' => 'monthly', 'trialDays' => 0,
        ])->assertOk()->assertJsonPath('priceOnRequest', true)->assertJsonPath('preco', '899.00');

        $this->assertTrue($plano->fresh()->price_on_request);
    }

    public function test_billing_global_exige_autorizacao(): void
    {
        // Sem autenticação.
        app(CurrentTenant::class)->forget();
        $this->getJson('/api/platform/saas-subscriptions')->assertUnauthorized();

        // Usuário de tenant (não platform admin) — criado sob o contexto do tenant.
        $user = app(CurrentTenant::class)->run($this->tenant, fn () => User::create([
            'name' => 'Recepção', 'email' => 'r@t.com', 'password' => 'senha1234',
        ]));
        Sanctum::actingAs($user);
        $this->getJson('/api/platform/saas-subscriptions')->assertForbidden();
    }
}
