<?php

namespace Tests\Feature;

use App\Enums\SaasSubscriptionStatus;
use App\Models\Barbeiro;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\SaasBillingManager;
use App\Support\SaasBilling\SubscriptionGate;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * Fase F — ciclo de vida da assinatura SaaS (plataforma → tenant). Estado
 * financeiro (SaasSubscription) separado do administrativo (Tenant.status).
 */
class SaasSubscriptionLifecycleTest extends TestCase
{
    use RefreshDatabase;

    private function plano(array $o = []): SaasPlan
    {
        return SaasPlan::create(array_merge([
            'nome' => 'Pro', 'slug' => 'pro-'.uniqid(), 'preco' => '0.00',
            'billing_interval' => 'monthly', 'trial_days' => 0,
            'max_barbers' => null, 'max_users' => null, 'max_whatsapp_messages' => null,
            'allow_custom_whatsapp' => false, 'allow_online_payments' => false, 'features' => [], 'ativo' => true,
        ], $o));
    }

    private function manager(): SaasBillingManager
    {
        return app(SaasBillingManager::class);
    }

    public function test_tenant_recebe_plano_correto(): void
    {
        $plano = $this->plano();

        $sub = $this->manager()->subscribe($this->tenant, $plano);

        $this->assertSame($plano->id, $sub->saas_plan_id);
        $this->assertSame($this->tenant->id, $sub->tenant_id);
    }

    public function test_tenant_possui_apenas_uma_assinatura_vigente(): void
    {
        $plano = $this->plano();
        $this->manager()->subscribe($this->tenant, $plano);

        $this->expectException(\RuntimeException::class);
        $this->manager()->subscribe($this->tenant, $plano);
    }

    public function test_trial_permite_acesso(): void
    {
        $sub = SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $this->plano()->id,
            'status' => SaasSubscriptionStatus::Trialing, 'trial_ends_at' => now()->addDays(10),
            'current_period_end' => now()->addDays(10),
        ]);

        $this->assertTrue(SubscriptionGate::for($this->tenant)->allowsPlatformAccess());
    }

    public function test_trial_expirado_sem_pagamento_vira_past_due(): void
    {
        $this->travelTo(Carbon::parse('2030-01-01 12:00:00'));
        $sub = SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $this->plano()->id,
            'status' => SaasSubscriptionStatus::Trialing, 'trial_ends_at' => now()->subDay(),
            'current_period_end' => now()->subDay(),
        ]);

        $this->artisan('saas:process-subscription-lifecycle')->assertSuccessful();

        $sub->refresh();
        $this->assertSame(SaasSubscriptionStatus::PastDue, $sub->status);
        $this->assertNotNull($sub->grace_period_ends_at);
    }

    public function test_active_permite_acesso(): void
    {
        SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $this->plano()->id,
            'status' => SaasSubscriptionStatus::Active, 'current_period_end' => now()->addMonth(),
        ]);

        $this->assertTrue(SubscriptionGate::for($this->tenant)->allowsPlatformAccess());
    }

    public function test_past_due_dentro_do_grace_permite_acesso(): void
    {
        SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $this->plano()->id,
            'status' => SaasSubscriptionStatus::PastDue, 'grace_period_ends_at' => now()->addDays(3),
        ]);

        $this->assertTrue(SubscriptionGate::for($this->tenant)->allowsPlatformAccess());
    }

    public function test_grace_expirado_suspende_acesso(): void
    {
        $this->travelTo(Carbon::parse('2030-02-01 12:00:00'));
        $sub = SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $this->plano()->id,
            'status' => SaasSubscriptionStatus::PastDue, 'grace_period_ends_at' => now()->subDay(),
        ]);

        $this->artisan('saas:process-subscription-lifecycle')->assertSuccessful();

        $sub->refresh();
        $this->assertSame(SaasSubscriptionStatus::Suspended, $sub->status);
        $this->assertFalse(SubscriptionGate::for($this->tenant)->allowsPlatformAccess());
    }

    public function test_cancelamento_mantem_acesso_ate_o_fim_do_periodo(): void
    {
        SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $this->plano()->id,
            'status' => SaasSubscriptionStatus::Active, 'current_period_end' => now()->addDays(20),
        ]);

        $sub = $this->manager()->cancel($this->tenant);

        $this->assertNotNull($sub->cancelled_at);
        $this->assertSame(SaasSubscriptionStatus::Canceled, $sub->status);
        // Acesso continua até current_period_end.
        $this->assertTrue(SubscriptionGate::for($this->tenant)->allowsPlatformAccess());
    }

    public function test_downgrade_nunca_remove_dados(): void
    {
        $premium = $this->plano(['nome' => 'Premium', 'max_barbers' => null]);
        $start = $this->plano(['nome' => 'Start', 'max_barbers' => 3]);
        $this->manager()->subscribe($this->tenant, $premium);

        // Tenant com 6 barbeiros no plano maior.
        app(CurrentTenant::class)->run($this->tenant, function () {
            for ($i = 0; $i < 6; $i++) {
                Barbeiro::create([
                    'id' => 'b'.$i, 'nome' => 'B'.$i, 'iniciais' => 'BX', 'cor' => '#000',
                    'especialidades' => 'Corte', 'nota_media' => 0, 'avaliacoes' => 0,
                    'horario' => '—', 'ativo' => true, 'dias_trabalho' => [2, 3, 4], 'inicio_min' => 540, 'fim_min' => 1140,
                ]);
            }
        });

        $this->manager()->changePlan($this->tenant, $start);

        // Downgrade não apaga barbeiros existentes.
        $total = app(CurrentTenant::class)->run($this->tenant, fn () => Barbeiro::count());
        $this->assertSame(6, $total);
    }

    public function test_tenant_a_nunca_altera_subscription_de_b(): void
    {
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        $this->manager()->subscribe($this->tenant, $this->plano());
        $subB = $this->manager()->subscribe($tenantB, $this->plano());

        // Cancelar em A não toca em B.
        $this->manager()->cancel($this->tenant);

        $subB->refresh();
        $this->assertSame(SaasSubscriptionStatus::Active, $subB->status);
        $this->assertNull($subB->cancelled_at);
    }
}
