<?php

namespace Tests\Feature;

use App\Enums\SaasSubscriptionStatus;
use App\Enums\UserType;
use App\Models\SaasBillingAuditLog;
use App\Models\SaasBillingProfile;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Platform\PlatformMetrics;
use App\Support\SaasBilling\SaasBillingManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Valor combinado com a AW Code por barbearia: substitui o preço do plano em
 * todo envio de valor ao Asaas (criação, troca, reconciliação), só nas
 * próximas cobranças, com motivo e histórico. O dono não troca de plano
 * sozinho enquanto houver valor combinado.
 */
class SaasPrecoCombinadoTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('saas_billing.provider', 'asaas');
        config()->set('saas_billing.asaas.environment', 'sandbox');
        config()->set('saas_billing.asaas.api_key', 'PLAT_KEY');
        $this->tenant->update(['cnpj' => '11222333000181']);
        Http::preventStrayRequests();
    }

    private function plano(string $nome, string $preco, string $intervalo = 'monthly'): SaasPlan
    {
        return SaasPlan::create([
            'nome' => $nome, 'slug' => strtolower($nome).'-'.uniqid(), 'preco' => $preco,
            'billing_interval' => $intervalo, 'trial_days' => 0, 'allow_custom_whatsapp' => false,
            'allow_online_payments' => true, 'features' => [], 'ativo' => true,
        ]);
    }

    private function assinatura(SaasPlan $plano, ?string $remota = 'sub_1', array $o = []): SaasSubscription
    {
        return SaasSubscription::create(array_merge([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $plano->id, 'provider' => 'asaas',
            'provider_subscription_id' => $remota, 'status' => SaasSubscriptionStatus::Active,
            'current_period_end' => now()->addMonth(),
        ], $o));
    }

    private function admin(): User
    {
        $admin = new User;
        $admin->forceFill([
            'name' => 'Admin', 'email' => 'admin@plataforma.com', 'password' => 'senha1234',
            'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $admin->saveQuietly();
        app(CurrentTenant::class)->forget();
        Sanctum::actingAs($admin);

        return $admin;
    }

    private function valorEnviado(string $remota): ?float
    {
        $ultimo = collect(Http::recorded())
            ->filter(fn ($par) => $par[0]->method() === 'POST' && str_ends_with($par[0]->url(), "/subscriptions/{$remota}"))
            ->last();

        return $ultimo ? (float) data_get($ultimo[0]->data(), 'value') : null;
    }

    public function test_admin_combina_valor_so_para_as_proximas_cobrancas_e_fica_no_historico(): void
    {
        Http::fake(['*/subscriptions/*' => Http::response(['id' => 'sub_1', 'status' => 'ACTIVE'], 200)]);
        $pro = $this->plano('Pro', '199.90');
        $sub = $this->assinatura($pro);
        SaasInvoice::create([
            'tenant_id' => $this->tenant->id, 'saas_subscription_id' => $sub->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_emitida', 'amount' => '199.90', 'status' => 'pending', 'due_at' => now()->addDays(3),
        ]);
        $this->admin();

        $this->postJson("/api/platform/tenants/{$this->tenant->id}/subscription/contracted-price", [
            'valor' => 149.9, 'motivo' => 'Contrato anual com desconto',
        ])->assertOk()->assertJsonPath('valorCobrado', '149.90');

        $this->assertSame(149.9, $this->valorEnviado('sub_1'));
        Http::assertSent(fn ($r) => str_ends_with($r->url(), '/subscriptions/sub_1') && data_get($r->data(), 'updatePendingPayments') === false);
        $sub->refresh();
        $this->assertSame('149.90', $sub->contracted_price);
        $this->assertSame('Contrato anual com desconto', $sub->contracted_price_note);
        // A cobrança já emitida fica no valor anterior.
        $this->assertSame('199.90', SaasInvoice::where('provider_payment_id', 'pay_emitida')->value('amount'));

        $detalhe = $this->getJson("/api/platform/tenants/{$this->tenant->id}")->assertOk();
        $detalhe->assertJsonPath('subscription.precoCombinado', '149.90')
            ->assertJsonPath('subscription.precoCatalogo', '199.90')
            ->assertJsonPath('subscription.historicoPreco.0.motivo', 'Contrato anual com desconto');
    }

    public function test_valor_recusado_pelo_asaas_nao_muda_nada(): void
    {
        Http::fake(['*/subscriptions/*' => Http::response(['errors' => [['code' => 'invalid_value']]], 400)]);
        $sub = $this->assinatura($this->plano('Pro', '199.90'));
        $this->admin();

        $this->postJson("/api/platform/tenants/{$this->tenant->id}/subscription/contracted-price", [
            'valor' => 149.9, 'motivo' => 'Desconto de parceria',
        ])->assertUnprocessable();

        $this->assertNull($sub->refresh()->contracted_price);
    }

    public function test_regras_do_valor_combinado(): void
    {
        Http::fake(['*/subscriptions/*' => Http::response(['status' => 'ACTIVE'], 200)]);
        $gratis = $this->plano('Free', '0.00');
        $this->assinatura($gratis, null);
        $this->admin();
        $url = "/api/platform/tenants/{$this->tenant->id}/subscription/contracted-price";

        $this->postJson($url, ['valor' => 149.9, 'motivo' => 'Desconto'])->assertUnprocessable(); // plano grátis
        $this->postJson($url, ['valor' => 2, 'motivo' => 'Desconto grande'])->assertUnprocessable()->assertJsonValidationErrorFor('valor');
        $this->postJson($url, ['valor' => 149.9])->assertUnprocessable()->assertJsonValidationErrorFor('motivo');
    }

    public function test_voltar_ao_preco_do_plano(): void
    {
        Http::fake(['*/subscriptions/*' => Http::response(['status' => 'ACTIVE'], 200)]);
        $sub = $this->assinatura($this->plano('Pro', '199.90'), 'sub_1', ['contracted_price' => '149.90']);
        $this->admin();

        $this->postJson("/api/platform/tenants/{$this->tenant->id}/subscription/contracted-price", [
            'valor' => null, 'motivo' => 'Fim do contrato promocional',
        ])->assertOk()->assertJsonPath('valorCobrado', '199.90');

        $this->assertSame(199.9, $this->valorEnviado('sub_1'));
        $this->assertNull($sub->refresh()->contracted_price);
    }

    public function test_recorrencia_nova_nasce_com_o_valor_combinado(): void
    {
        Http::fake([
            '*/customers' => Http::response(['id' => 'cus_1'], 200),
            '*/subscriptions*' => fn ($r) => $r->method() === 'GET'
                ? Http::response(['data' => []], 200)
                : Http::response(['id' => 'sub_nova', 'status' => 'ACTIVE'], 200),
        ]);
        $pro = $this->plano('Pro', '199.90');
        $sub = $this->assinatura($pro, null, ['contracted_price' => '99.00']);

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $pro, $sub);

        Http::assertSent(fn ($r) => $r->method() === 'POST' && str_ends_with($r->url(), '/subscriptions')
            && abs((float) data_get($r->data(), 'value') - 99.0) < 0.001);
    }

    public function test_reconciliacao_respeita_o_valor_combinado(): void
    {
        Http::fake(['*/subscriptions/*' => Http::response(['id' => 'sub_1', 'status' => 'ACTIVE', 'value' => 149.90], 200)]);
        $sub = $this->assinatura($this->plano('Pro', '199.90'), 'sub_1', ['contracted_price' => '149.90']);

        $this->assertFalse(app(SaasBillingManager::class)->reconcilePlan($sub));
        Http::assertNotSent(fn ($r) => $r->method() === 'POST');
    }

    public function test_troca_pelo_admin_aplica_o_valor_informado_ou_volta_ao_preco_do_plano(): void
    {
        Http::fake(['*/subscriptions/*' => Http::response(['status' => 'ACTIVE'], 200)]);
        $pro = $this->plano('Pro', '199.90');
        $max = $this->plano('Max', '299.90');
        $sub = $this->assinatura($pro, 'sub_1', ['contracted_price' => '149.90']);
        $this->admin();

        $this->postJson("/api/platform/tenants/{$this->tenant->id}/subscription/change-plan", [
            'saasPlanId' => $max->id, 'precoCombinado' => 239.9, 'motivo' => 'Upgrade com o mesmo desconto',
        ])->assertOk();
        $this->assertSame(239.9, $this->valorEnviado('sub_1'));
        $this->assertSame('239.90', $sub->refresh()->contracted_price);

        $this->postJson("/api/platform/tenants/{$this->tenant->id}/subscription/change-plan", ['saasPlanId' => $pro->id])->assertOk();
        $this->assertSame(199.9, $this->valorEnviado('sub_1'));
        $this->assertNull($sub->refresh()->contracted_price);
    }

    public function test_dono_nao_troca_de_plano_sozinho_com_valor_combinado(): void
    {
        $pro = $this->plano('Pro', '199.90');
        $max = $this->plano('Max', '299.90');
        $this->assinatura($pro, 'sub_1', ['contracted_price' => '149.90']);
        $this->atuarComoDono();

        $this->getJson('/api/billing/plans')->assertOk()->assertJsonPath('blocked.reason', 'negotiated_price');
        $this->postJson('/api/billing/plan', ['saasPlanId' => $max->id])->assertUnprocessable();
        $this->getJson('/api/billing')->assertOk()
            ->assertJsonPath('plan.valorCobrado', '149.90')
            ->assertJsonPath('plan.valorCombinado', true);
    }

    public function test_mrr_usa_o_valor_combinado(): void
    {
        $pro = $this->plano('Pro', '199.90');
        $this->assinatura($pro, 'sub_1', ['contracted_price' => '149.90']);
        $outro = $this->criarTenant('t-b', 'outra');
        SaasSubscription::create([
            'tenant_id' => $outro->id, 'saas_plan_id' => $pro->id, 'provider' => 'asaas',
            'status' => SaasSubscriptionStatus::Active, 'current_period_end' => now()->addMonth(),
        ]);

        $this->assertSame('349.80', data_get(app(PlatformMetrics::class)->atual(), 'mrr'));
    }

    public function test_ciclo_do_plano_com_assinantes_nao_muda(): void
    {
        $pro = $this->plano('Pro', '199.90');
        $this->assinatura($pro);
        $this->admin();

        $this->patchJson("/api/platform/saas-plans/{$pro->id}", [
            'nome' => 'Pro', 'preco' => 199.9, 'billingInterval' => 'yearly', 'trialDays' => 0,
        ])->assertUnprocessable()->assertJsonValidationErrorFor('billingInterval');
    }

    public function test_dono_nao_apaga_o_valor_combinado_mesmo_em_corrida(): void
    {
        // A tela leu os planos antes de a AW Code combinar o valor; a troca chega depois.
        Http::fake();
        $pro = $this->plano('Pro', '199.90');
        $max = $this->plano('Max', '299.90');
        $sub = $this->assinatura($pro, 'sub_1', ['contracted_price' => '149.90']);

        try {
            app(SaasBillingManager::class)->changePlan($this->tenant, $max, 'tenant_owner');
            $this->fail('A troca pelo dono deveria ser recusada.');
        } catch (\RuntimeException) {
        }

        Http::assertNothingSent();
        $sub->refresh();
        $this->assertSame($pro->id, $sub->saas_plan_id);
        $this->assertSame('149.90', $sub->contracted_price);
    }

    public function test_troca_pela_plataforma_espera_outra_mudanca_de_plano(): void
    {
        Http::fake();
        $pro = $this->plano('Pro', '199.90');
        $max = $this->plano('Max', '299.90');
        $sub = $this->assinatura($pro);
        Cache::lock('saas-plan-change:'.$this->tenant->id, 120)->get(); // valor combinado/dono em andamento
        $this->admin();

        $this->postJson("/api/platform/tenants/{$this->tenant->id}/subscription/change-plan", ['saasPlanId' => $max->id])->assertStatus(409);

        Http::assertNothingSent();
        $this->assertSame($pro->id, $sub->refresh()->saas_plan_id);
    }

    public function test_valor_combinado_recusado_com_troca_agendada_ja_vencida(): void
    {
        Http::fake();
        $pro = $this->plano('Pro', '199.90');
        $gratis = $this->plano('Free', '0.00');
        // A data já passou, mas o ciclo diário ainda não aplicou a troca.
        $sub = $this->assinatura($pro, null, ['pending_saas_plan_id' => $gratis->id, 'pending_plan_effective_at' => now()->subHours(3)]);
        $this->admin();

        $this->postJson("/api/platform/tenants/{$this->tenant->id}/subscription/contracted-price", [
            'valor' => 99, 'motivo' => 'Desconto de parceria',
        ])->assertUnprocessable();

        $this->assertNull($sub->refresh()->contracted_price);
        Http::assertNothingSent();
    }

    public function test_troca_agendada_aplicada_limpa_o_valor_combinado(): void
    {
        $pro = $this->plano('Pro', '199.90');
        $gratis = $this->plano('Free', '0.00');
        $sub = $this->assinatura($pro, null, [
            'contracted_price' => '149.90', 'pending_saas_plan_id' => $gratis->id, 'pending_plan_effective_at' => now()->subHour(),
        ]);

        $this->assertTrue(app(SaasBillingManager::class)->applyScheduledChange($sub));

        $sub->refresh();
        $this->assertSame($gratis->id, $sub->saas_plan_id);
        $this->assertNull($sub->contracted_price);
        $this->assertSame(0.0, $sub->valorCobrado($gratis));
        $log = SaasBillingAuditLog::where('event', 'contracted_price_set')->latest('id')->first();
        $this->assertNull($log->meta['to']);
    }

    public function test_ciclo_do_plano_com_rebaixamento_agendado_para_ele_nao_muda(): void
    {
        $pro = $this->plano('Pro', '199.90');
        $basico = $this->plano('Basico', '99.90');
        $this->assinatura($pro, 'sub_1', ['pending_saas_plan_id' => $basico->id, 'pending_plan_effective_at' => now()->addDays(10)]);
        $this->admin();

        $this->patchJson("/api/platform/saas-plans/{$basico->id}", [
            'nome' => 'Basico', 'preco' => 99.9, 'billingInterval' => 'yearly', 'trialDays' => 0,
        ])->assertUnprocessable()->assertJsonValidationErrorFor('billingInterval');
    }

    public function test_recorrencia_reaproveitada_recebe_o_valor_combinado(): void
    {
        // A criação anterior ficou sem resposta, mas o Asaas criou a recorrência
        // com o preço de tabela; o valor foi combinado nesse meio-tempo.
        Http::fake([
            '*/subscriptions/sub_rem' => Http::response(['id' => 'sub_rem', 'status' => 'ACTIVE', 'value' => 99], 200),
            '*/subscriptions?*' => Http::response(['data' => [['id' => 'sub_rem', 'status' => 'ACTIVE', 'value' => 199.9]]], 200),
            '*' => Http::response(['data' => []], 200),
        ]);
        SaasBillingProfile::create(['tenant_id' => $this->tenant->id, 'provider' => 'asaas', 'provider_customer_id' => 'cus_1']);
        $pro = $this->plano('Pro', '199.90');
        $sub = $this->assinatura($pro, null, ['contracted_price' => '99.00']);

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $pro, $sub);

        $this->assertSame('sub_rem', $sub->refresh()->provider_subscription_id);
        $this->assertSame(99.0, $this->valorEnviado('sub_rem'));
        Http::assertNotSent(fn ($r) => $r->method() === 'POST' && str_ends_with($r->url(), '/subscriptions'));
    }

    public function test_valor_combinado_sem_resposta_do_asaas_confere_antes_de_decidir(): void
    {
        $valorRemoto = 149.9;
        Http::fake(['*/subscriptions/sub_1' => function ($r) use (&$valorRemoto) {
            return $r->method() === 'POST'
                ? Http::response(['errors' => [['code' => '504']]], 504)
                : Http::response(['id' => 'sub_1', 'status' => 'ACTIVE', 'value' => $valorRemoto], 200);
        }]);
        $sub = $this->assinatura($this->plano('Pro', '199.90'));
        $this->admin();
        $url = "/api/platform/tenants/{$this->tenant->id}/subscription/contracted-price";

        // O valor novo entrou no Asaas apesar do timeout: grava.
        $this->postJson($url, ['valor' => 149.9, 'motivo' => 'Contrato anual com desconto'])->assertOk();
        $this->assertSame('149.90', $sub->refresh()->contracted_price);

        // Não entrou: nada muda aqui e a mensagem não afirma recusa.
        $resposta = $this->postJson($url, ['valor' => 129.9, 'motivo' => 'Novo desconto anual'])->assertUnprocessable();
        $this->assertStringContainsString('não respondeu', (string) $resposta->json('message'));
        $this->assertSame('149.90', $sub->refresh()->contracted_price);
        $this->assertDatabaseHas('saas_billing_audit_logs', ['event' => 'contracted_price_uncertain']);
    }

    public function test_historico_do_valor_combinado_inclui_a_troca_de_plano(): void
    {
        Http::fake(['*/subscriptions/*' => Http::response(['status' => 'ACTIVE'], 200)]);
        $pro = $this->plano('Pro', '199.90');
        $max = $this->plano('Max', '299.90');
        $this->assinatura($pro, 'sub_1', ['contracted_price' => '149.90']);
        $this->admin();
        $troca = "/api/platform/tenants/{$this->tenant->id}/subscription/change-plan";

        $this->postJson($troca, ['saasPlanId' => $max->id, 'precoCombinado' => 239.9, 'motivo' => 'Upgrade com desconto'])->assertOk();
        $this->getJson("/api/platform/tenants/{$this->tenant->id}")->assertOk()
            ->assertJsonPath('subscription.historicoPreco.0.para', 239.9)
            ->assertJsonPath('subscription.historicoPreco.0.motivo', 'Upgrade com desconto');

        $this->travel(1)->minutes();
        $this->postJson($troca, ['saasPlanId' => $pro->id])->assertOk();
        $this->getJson("/api/platform/tenants/{$this->tenant->id}")->assertOk()
            ->assertJsonPath('subscription.historicoPreco.0.de', 239.9)
            ->assertJsonPath('subscription.historicoPreco.0.para', null);
    }

    public function test_plano_atual_mostra_ao_dono_o_valor_combinado(): void
    {
        $pro = $this->plano('Pro', '199.90');
        $this->plano('Max', '299.90');
        $this->assinatura($pro, 'sub_1', ['contracted_price' => '149.90']);
        $this->atuarComoDono();

        $planos = collect($this->getJson('/api/billing/plans')->assertOk()->json('plans'));
        $this->assertSame('149.90', $planos->firstWhere('id', $pro->id)['chargedPrice']);
        $this->assertNull($planos->firstWhere('nome', 'Max')['chargedPrice']);
    }
}
