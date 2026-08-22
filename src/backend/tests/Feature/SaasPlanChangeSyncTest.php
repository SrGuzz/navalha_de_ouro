<?php

namespace Tests\Feature;

use App\Enums\SaasSubscriptionStatus;
use App\Enums\UserType;
use App\Events\SaasPlanChanged;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\SaasBillingManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Fase F.1 — troca de plano sincroniza com o provider (remote-first), com o
 * valor vindo SEMPRE do SaasPlan, consistência local↔remoto e reconciliação de
 * divergência.
 */
class SaasPlanChangeSyncTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('saas_billing.asaas.environment', 'sandbox');
        config()->set('saas_billing.asaas.api_key', 'PLAT_KEY');
    }

    private function plano(string $nome, string $preco): SaasPlan
    {
        return SaasPlan::create([
            'nome' => $nome, 'slug' => strtolower($nome).'-'.uniqid(), 'preco' => $preco,
            'billing_interval' => 'monthly', 'trial_days' => 0, 'allow_custom_whatsapp' => false,
            'allow_online_payments' => true, 'features' => [], 'ativo' => true,
        ]);
    }

    private function assinatura(Tenant $tenant, string $providerSubId, SaasPlan $plano): SaasSubscription
    {
        return SaasSubscription::create([
            'tenant_id' => $tenant->id, 'saas_plan_id' => $plano->id, 'provider' => 'asaas',
            'provider_subscription_id' => $providerSubId, 'status' => SaasSubscriptionStatus::Active,
            'current_period_end' => now()->addMonth(),
        ]);
    }

    private function fakeUpdateOk(): void
    {
        Http::fake(['*/subscriptions/*' => Http::response(['status' => 'ACTIVE', 'value' => 199.90], 200)]);
    }

    public function test_troca_chama_provider_com_valor_do_plano_e_atualiza_local(): void
    {
        $this->fakeUpdateOk();
        $start = $this->plano('Start', '99.90');
        $pro = $this->plano('Pro', '199.90');
        $sub = $this->assinatura($this->tenant, 'sub_1', $start);

        app(SaasBillingManager::class)->changePlan($this->tenant, $pro);

        $this->assertSame($pro->id, $sub->refresh()->saas_plan_id); // local atualizado
        Http::assertSent(fn ($req) => $req->method() === 'POST'
            && str_ends_with($req->url(), '/subscriptions/sub_1')
            && abs(((float) data_get($req->data(), 'value')) - 199.90) < 0.001);
    }

    public function test_falha_remota_mantem_plano_local_anterior(): void
    {
        Http::fake(['*/subscriptions/*' => Http::response(['errors' => [['code' => 'invalid', 'description' => 'x']]], 400)]);
        Event::fake([SaasPlanChanged::class]);
        $start = $this->plano('Start', '99.90');
        $pro = $this->plano('Pro', '199.90');
        $sub = $this->assinatura($this->tenant, 'sub_1', $start);

        try {
            app(SaasBillingManager::class)->changePlan($this->tenant, $pro);
            $this->fail('Esperava exceção ao provider recusar.');
        } catch (\RuntimeException) {
            // esperado
        }

        $this->assertSame($start->id, $sub->refresh()->saas_plan_id); // inalterado
        Event::assertNotDispatched(SaasPlanChanged::class);
    }

    public function test_frontend_nao_define_valor_arbitrario(): void
    {
        $this->fakeUpdateOk();
        Sanctum::actingAs($this->platformAdmin());
        app(CurrentTenant::class)->forget();

        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        $start = $this->plano('Start', '99.90');
        $pro = $this->plano('Pro', '199.90');
        $this->assinatura($tenantB, 'sub_b', $start);

        // Manda "value" e "preco" arbitrários — devem ser ignorados.
        $this->postJson("/api/platform/tenants/{$tenantB->id}/subscription/change-plan", [
            'saasPlanId' => $pro->id, 'value' => 1, 'preco' => 1, 'price' => 1,
        ])->assertOk();

        Http::assertSent(fn ($req) => str_ends_with($req->url(), '/subscriptions/sub_b')
            && abs(((float) data_get($req->data(), 'value')) - 199.90) < 0.001);
    }

    public function test_tenant_a_nao_altera_subscription_de_b(): void
    {
        $this->fakeUpdateOk();
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        $start = $this->plano('Start', '99.90');
        $pro = $this->plano('Pro', '199.90');
        $subA = $this->assinatura($this->tenant, 'sub_a', $start);
        $subB = $this->assinatura($tenantB, 'sub_b', $start);

        app(SaasBillingManager::class)->changePlan($this->tenant, $pro);

        $this->assertSame($pro->id, $subA->refresh()->saas_plan_id);
        $this->assertSame($start->id, $subB->refresh()->saas_plan_id); // B intacto
        Http::assertNotSent(fn ($req) => str_ends_with($req->url(), '/subscriptions/sub_b'));
    }

    public function test_evento_saasplanchanged_nao_e_duplicado(): void
    {
        $this->fakeUpdateOk();
        Event::fake([SaasPlanChanged::class]);
        $start = $this->plano('Start', '99.90');
        $pro = $this->plano('Pro', '199.90');
        $this->assinatura($this->tenant, 'sub_1', $start);

        app(SaasBillingManager::class)->changePlan($this->tenant, $pro);

        Event::assertDispatchedTimes(SaasPlanChanged::class, 1);
    }

    public function test_reconciliacao_lida_com_divergencia(): void
    {
        // Remoto 129,90 diverge do plano local 199,90 → re-aplica no provider.
        Http::fake(['*/subscriptions/*' => function ($request) {
            return $request->method() === 'GET'
                ? Http::response(['status' => 'ACTIVE', 'value' => 129.90], 200)
                : Http::response(['status' => 'ACTIVE', 'value' => 199.90], 200);
        }]);
        $pro = $this->plano('Pro', '199.90');
        $sub = $this->assinatura($this->tenant, 'sub_1', $pro);

        $tratou = app(SaasBillingManager::class)->reconcilePlan($sub);

        $this->assertTrue($tratou);
        Http::assertSent(fn ($req) => $req->method() === 'POST'
            && str_ends_with($req->url(), '/subscriptions/sub_1')
            && abs(((float) data_get($req->data(), 'value')) - 199.90) < 0.001);
        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'tenant_id' => $this->tenant->id, 'event' => 'subscription_out_of_sync',
        ]);
    }

    public function test_reconciliacao_sem_divergencia_nao_reaplica(): void
    {
        Http::fake(['*/subscriptions/*' => Http::response(['status' => 'ACTIVE', 'value' => 199.90], 200)]);
        $pro = $this->plano('Pro', '199.90');
        $sub = $this->assinatura($this->tenant, 'sub_1', $pro);

        $tratou = app(SaasBillingManager::class)->reconcilePlan($sub);

        $this->assertFalse($tratou);
        Http::assertNotSent(fn ($req) => $req->method() === 'POST');
    }

    private function platformAdmin(): User
    {
        $admin = new User;
        $admin->forceFill([
            'name' => 'Admin', 'email' => 'admin@plataforma.com', 'password' => 'senha1234',
            'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $admin->saveQuietly();

        return $admin;
    }
}
