<?php

namespace Tests\Feature;

use App\Enums\SaasSubscriptionStatus;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Fase F — gate de acesso por assinatura (CheckTenantSubscription). Suspenso não
 * usa a plataforma, mas continua podendo acessar billing/auth para regularizar.
 */
class SaasBillingGateTest extends TestCase
{
    use RefreshDatabase;

    private function assinatura(SaasSubscriptionStatus $status, array $o = []): SaasSubscription
    {
        $plano = SaasPlan::create([
            'nome' => 'Pro', 'slug' => 'pro-'.uniqid(), 'preco' => '129.90', 'billing_interval' => 'monthly',
            'trial_days' => 0, 'allow_custom_whatsapp' => false, 'allow_online_payments' => true, 'features' => [], 'ativo' => true,
        ]);

        return SaasSubscription::create(array_merge([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $plano->id, 'status' => $status,
        ], $o));
    }

    public function test_tenant_suspenso_nao_acessa_funcionalidades_normais(): void
    {
        $this->assinatura(SaasSubscriptionStatus::Suspended);

        $this->getJson('/api/barbeiros')
            ->assertStatus(403)
            ->assertJsonPath('code', 'subscription_inactive');
    }

    public function test_tenant_suspenso_acessa_rotas_de_billing(): void
    {
        $this->assinatura(SaasSubscriptionStatus::Suspended);
        $this->atuarComoDono(); // billing é restrito ao dono (mesmo suspenso)

        $this->getJson('/api/billing')->assertOk()->assertJsonPath('access', false);
    }

    public function test_tenant_suspenso_consegue_deslogar(): void
    {
        $this->assinatura(SaasSubscriptionStatus::Suspended);

        // Rota de auth continua acessível (whitelist) mesmo suspenso.
        $this->postJson('/api/auth/cliente/login', ['identificador' => 'x', 'password' => 'y'])
            ->assertStatus(422); // chega ao controller (não é bloqueado com 403)
    }

    public function test_assinatura_ativa_permite_acesso_normal(): void
    {
        $this->assinatura(SaasSubscriptionStatus::Active, ['current_period_end' => now()->addMonth()]);

        $this->getJson('/api/barbeiros')->assertOk();
    }

    public function test_sem_assinatura_nao_bloqueia(): void
    {
        // Tenant base não tem assinatura → grandfather.
        $this->getJson('/api/barbeiros')->assertOk();
    }
}
