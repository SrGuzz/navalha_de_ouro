<?php

namespace Tests\Feature;

use App\Enums\SaasSubscriptionStatus;
use App\Enums\TenantStatus;
use App\Enums\UserType;
use App\Models\Payment;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use App\Models\User;
use App\Models\WhatsAppAccount;
use App\Models\WhatsAppMessage;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Fase G — painel administrativo da plataforma. Testes de API (autorização e
 * comportamento), como exige o item 22.
 */
class PlatformPanelTest extends TestCase
{
    use RefreshDatabase;

    private function comoAdmin(): User
    {
        $admin = new User;
        $admin->forceFill([
            'name' => 'Super Admin', 'email' => 'admin@plataforma.com', 'password' => 'senha1234',
            'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $admin->saveQuietly();
        Sanctum::actingAs($admin);
        app(CurrentTenant::class)->forget(); // contexto de plataforma

        return $admin;
    }

    private function usuarioTenant(?UserType $tipo = null): User
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($tipo) {
            $u = new User;
            $u->forceFill([
                'name' => 'Recepção', 'email' => 'r'.uniqid().'@t.com', 'password' => 'senha1234',
                'user_type' => $tipo ?? UserType::Tenant, 'tenant_id' => $this->tenant->id,
            ]);
            $u->saveQuietly();

            return $u;
        });
    }

    private function plano(string $nome, string $preco = '0.00'): SaasPlan
    {
        return SaasPlan::create([
            'nome' => $nome, 'slug' => strtolower($nome).'-'.uniqid(), 'preco' => $preco,
            'billing_interval' => 'monthly', 'trial_days' => 0, 'allow_custom_whatsapp' => false,
            'allow_online_payments' => false, 'features' => [], 'ativo' => true,
        ]);
    }

    // --- Autorização ---

    public function test_platform_admin_acessa_o_painel(): void
    {
        $this->comoAdmin();
        $this->getJson('/api/platform/dashboard')->assertOk()->assertJsonStructure(['tenants', 'subscriptions', 'invoices', 'mrr']);
    }

    public function test_usuario_tenant_recebe_403(): void
    {
        Sanctum::actingAs($this->usuarioTenant());
        $this->getJson('/api/platform/dashboard')->assertForbidden();
    }

    public function test_tenant_id_null_sem_role_nao_acessa(): void
    {
        // tenant_id null mas user_type = tenant → NÃO é platform admin.
        $u = new User;
        $u->forceFill(['name' => 'X', 'email' => 'x@x.com', 'password' => 'senha1234', 'user_type' => UserType::Tenant, 'tenant_id' => null]);
        $u->saveQuietly();
        Sanctum::actingAs($u);
        app(CurrentTenant::class)->forget();

        $this->getJson('/api/platform/dashboard')->assertForbidden();
    }

    // --- Tenants ---

    public function test_admin_lista_tenants_paginado(): void
    {
        $this->comoAdmin();
        $this->getJson('/api/platform/tenants')
            ->assertOk()
            ->assertJsonStructure(['data', 'current_page', 'per_page', 'total']);
    }

    public function test_filtro_por_busca_funciona(): void
    {
        $this->comoAdmin();
        $this->criarTenant('zeb', 'zebra', ['nome' => 'Zebra Cortes']);

        $resp = $this->getJson('/api/platform/tenants?busca=Zebra')->assertOk();
        $this->assertCount(1, $resp->json('data'));
        $this->assertSame('Zebra Cortes', $resp->json('data.0.nome'));
    }

    public function test_admin_visualiza_tenant_com_uso(): void
    {
        $this->comoAdmin();
        $this->getJson("/api/platform/tenants/{$this->tenant->id}")
            ->assertOk()
            ->assertJsonStructure(['id', 'usage' => ['users', 'barbers', 'whatsapp_messages'], 'subscription']);
    }

    public function test_admin_suspende_tenant_e_audita(): void
    {
        $admin = $this->comoAdmin();
        $this->postJson("/api/platform/tenants/{$this->tenant->id}/suspend")
            ->assertOk()->assertJsonPath('status', TenantStatus::Suspended->value);

        $this->assertDatabaseHas('platform_audit_logs', [
            'action' => 'tenant_suspended', 'target_id' => $this->tenant->id, 'actor_user_id' => $admin->id,
        ]);
    }

    public function test_tenant_suspenso_perde_acesso_normal(): void
    {
        $this->comoAdmin();
        $this->postJson("/api/platform/tenants/{$this->tenant->id}/suspend")->assertOk();

        // Acesso normal ao tenant (via subdomínio) é barrado pelo ResolveTenant.
        app(CurrentTenant::class)->forget();
        $this->getJson('http://navalhadeouro.'.config('tenant.domain').'/api/barbeiros')->assertForbidden();
    }

    public function test_admin_reativa_tenant(): void
    {
        $this->comoAdmin();
        $this->tenant->update(['status' => TenantStatus::Suspended]);

        $this->postJson("/api/platform/tenants/{$this->tenant->id}/activate")
            ->assertOk()->assertJsonPath('status', TenantStatus::Active->value);
    }

    // --- Billing (usa o SaasBillingService) ---

    public function test_alteracao_de_plano_usa_o_billing_service_e_ignora_preco_do_frontend(): void
    {
        config()->set('saas_billing.asaas.environment', 'sandbox');
        config()->set('saas_billing.asaas.api_key', 'PLAT_KEY');
        Http::fake(['*/subscriptions/*' => Http::response(['status' => 'ACTIVE', 'value' => 199.90], 200)]);

        $this->comoAdmin();
        $start = $this->plano('Start', '99.90');
        $pro = $this->plano('Pro', '199.90');
        $sub = SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $start->id, 'provider' => 'asaas',
            'provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::Active, 'current_period_end' => now()->addMonth(),
        ]);

        $this->postJson("/api/platform/tenants/{$this->tenant->id}/subscription/change-plan", [
            'saasPlanId' => $pro->id, 'value' => 1, 'preco' => 1,
        ])->assertOk();

        $this->assertSame($pro->id, $sub->refresh()->saas_plan_id);
        // Passou pelo provider com o valor do PLANO (não o do frontend).
        Http::assertSent(fn ($req) => str_ends_with($req->url(), '/subscriptions/sub_1')
            && abs(((float) data_get($req->data(), 'value')) - 199.90) < 0.001);
    }

    public function test_extensao_de_trial_e_auditada(): void
    {
        $this->comoAdmin();
        $pro = $this->plano('Pro', '0.00');
        SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $pro->id, 'status' => SaasSubscriptionStatus::Trialing,
            'trial_ends_at' => now()->addDays(3), 'current_period_end' => now()->addDays(3),
        ]);

        $this->postJson("/api/platform/tenants/{$this->tenant->id}/subscription/grant-trial", [
            'saasPlanId' => $pro->id, 'dias' => 7,
        ])->assertOk();

        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'tenant_id' => $this->tenant->id, 'event' => 'trial_extended', 'actor_type' => 'platform_admin',
        ]);
    }

    // --- Invoices / Payments (separação) ---

    public function test_invoice_nao_pode_ser_marcada_paga_manualmente(): void
    {
        $this->comoAdmin();
        $pro = $this->plano('Pro', '129.90');
        $sub = SaasSubscription::create(['tenant_id' => $this->tenant->id, 'saas_plan_id' => $pro->id, 'status' => 'active']);
        $inv = SaasInvoice::create([
            'tenant_id' => $this->tenant->id, 'saas_subscription_id' => $sub->id, 'provider' => 'asaas',
            'provider_payment_id' => 'inv_1', 'amount' => '129.90', 'status' => 'pending',
        ]);

        // Não há rota de escrita para faturas — só leitura.
        $this->patchJson("/api/platform/saas-invoices/{$inv->id}", ['status' => 'paid'])->assertStatus(405);
        $this->assertSame('pending', $inv->refresh()->status->value);
    }

    public function test_payments_e_saas_invoices_permanecem_separados(): void
    {
        $this->comoAdmin();
        $pro = $this->plano('Pro', '129.90');
        $sub = SaasSubscription::create(['tenant_id' => $this->tenant->id, 'saas_plan_id' => $pro->id, 'status' => 'active']);
        $inv = SaasInvoice::create([
            'tenant_id' => $this->tenant->id, 'saas_subscription_id' => $sub->id, 'provider' => 'asaas',
            'provider_payment_id' => 'inv_1', 'amount' => '129.90', 'status' => 'pending',
        ]);
        $pay = app(CurrentTenant::class)->run($this->tenant, fn () => Payment::create([
            'provider' => 'asaas', 'provider_payment_id' => 'pay_1', 'amount' => '30.00',
            'platform_fee' => '0.00', 'net_amount' => '30.00', 'method' => 'pix', 'status' => 'pending',
        ]));

        $payments = $this->getJson('/api/platform/payments')->assertOk()->json('data');
        $invoices = $this->getJson('/api/platform/saas-invoices')->assertOk()->json('data');

        $this->assertContains($pay->id, array_column($payments, 'id'));
        $this->assertNotContains($inv->id, array_column($payments, 'id'));
        $this->assertContains($inv->id, array_column($invoices, 'id'));
        $this->assertNotContains($pay->id, array_column($invoices, 'id'));
    }

    // --- WhatsApp ---

    public function test_tokens_whatsapp_nunca_aparecem(): void
    {
        $this->comoAdmin();
        app(CurrentTenant::class)->run($this->tenant, function () {
            WhatsAppAccount::create(['provider' => 'meta', 'phone_number_id' => 'PN', 'access_token' => 'SUPERSECRETTOKEN', 'status' => 'active']);
            WhatsAppMessage::create([
                'provider' => 'meta', 'account_type' => 'tenant', 'direction' => 'outbound',
                'template_name' => 'appointment_confirmation', 'message_type' => 'template',
                'recipient' => '5511999998888', 'status' => 'sent',
            ]);
        });

        $this->getJson('/api/platform/whatsapp/overview')->assertOk()->assertDontSee('SUPERSECRETTOKEN');
        $this->getJson('/api/platform/whatsapp/messages')->assertOk()->assertDontSee('SUPERSECRETTOKEN');
    }

    // --- Platform admins ---

    public function test_tenant_admin_nao_acessa_gestao_de_platform_admins(): void
    {
        Sanctum::actingAs($this->usuarioTenant());
        $this->getJson('/api/platform/platform-admins')->assertForbidden();
        $this->postJson('/api/platform/platform-admins', ['nome' => 'Hacker', 'email' => 'h@x.com', 'password' => 'senha1234'])
            ->assertForbidden();
    }

    public function test_admin_cria_platform_admin(): void
    {
        $this->comoAdmin();
        $this->postJson('/api/platform/platform-admins', ['nome' => 'Novo Admin', 'email' => 'novo@plat.com', 'password' => 'senha1234'])
            ->assertCreated()->assertJsonPath('ativo', true);

        $this->assertDatabaseHas('users', ['email' => 'novo@plat.com', 'user_type' => UserType::PlatformAdmin->value, 'tenant_id' => null]);
        $this->assertDatabaseHas('platform_audit_logs', ['action' => 'platform_admin_created']);
    }

    public function test_ultimo_platform_admin_ativo_nao_pode_ser_desabilitado(): void
    {
        $admin = $this->comoAdmin(); // único admin ativo

        $this->postJson("/api/platform/platform-admins/{$admin->id}/toggle")
            ->assertStatus(422)->assertJsonValidationErrorFor('admin');

        $this->assertNull($admin->fresh()->disabled_at);
    }

    public function test_pode_desabilitar_quando_ha_outro_admin_ativo(): void
    {
        $this->comoAdmin();
        $outro = new User;
        $outro->forceFill(['name' => 'Outro', 'email' => 'outro@plat.com', 'password' => 'senha1234', 'user_type' => UserType::PlatformAdmin, 'tenant_id' => null]);
        $outro->saveQuietly();

        $this->postJson("/api/platform/platform-admins/{$outro->id}/toggle")
            ->assertOk()->assertJsonPath('ativo', false);
        $this->assertNotNull($outro->fresh()->disabled_at);
        $this->assertDatabaseHas('platform_audit_logs', ['action' => 'platform_admin_disabled', 'target_id' => $outro->id]);
    }
}
