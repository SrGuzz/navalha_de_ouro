<?php

namespace Tests\Feature;

use App\Enums\SaasSubscriptionStatus;
use App\Enums\UserType;
use App\Models\Barbeiro;
use App\Models\Organization;
use App\Models\PlatformAuditLog;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\PlanFeatureManager;
use App\Support\SaasBilling\SaasBillingManager;
use App\Support\SaasBilling\SubscriptionGate;
use App\Support\SaasBilling\UsageLimitManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * A matriz paga a mensalidade da plataforma pelas filiais: a filial coberta
 * usa acesso, recursos e limites do plano da matriz (limites contados por
 * unidade), para junto com a matriz em atraso e nunca volta ao acesso grátis.
 */
class CoberturaMatrizTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $filial;

    private Organization $rede;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('saas_billing.provider', 'asaas');
        config()->set('saas_billing.asaas.environment', 'sandbox');
        config()->set('saas_billing.asaas.api_key', 'PLAT_KEY');
        Http::preventStrayRequests();

        $this->filial = $this->criarTenant('filial', 'filial', ['nome' => 'Navalha Centro']);
        $this->tenant->update(['nome' => 'Navalha Matriz']);
        $this->rede = Organization::create(['nome' => 'Rede Navalha', 'status' => Organization::STATUS_ACTIVE]);
        foreach ([$this->tenant, $this->filial] as $t) {
            $t->forceFill(['organization_id' => $this->rede->id])->save();
        }
        $this->rede->forceFill(['primary_tenant_id' => $this->tenant->id])->save();
    }

    private function plano(string $nome, string $preco, array $o = []): SaasPlan
    {
        return SaasPlan::create(array_merge([
            'nome' => $nome, 'slug' => strtolower($nome).'-'.uniqid(), 'preco' => $preco,
            'billing_interval' => 'monthly', 'trial_days' => 0, 'allow_custom_whatsapp' => false,
            'allow_online_payments' => true, 'features' => [], 'ativo' => true,
        ], $o));
    }

    private function assinatura(Tenant $t, SaasPlan $plano, array $o = []): SaasSubscription
    {
        return SaasSubscription::create(array_merge([
            'tenant_id' => $t->id, 'saas_plan_id' => $plano->id, 'provider' => 'asaas',
            'provider_subscription_id' => 'sub_'.$t->id, 'status' => SaasSubscriptionStatus::Active,
            'current_period_end' => now()->addMonth(),
        ], $o));
    }

    private function cobrir(?Tenant $t = null): Tenant
    {
        $t ??= $this->filial;
        $t->forceFill(['saas_billing_owner_id' => $this->tenant->id, 'saas_gerenciado_em' => now()])->save();

        return $t->refresh();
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

    private function url(string $sufixo = ''): string
    {
        return "/api/platform/organizations/{$this->rede->id}/units/{$this->filial->id}/cobertura{$sufixo}";
    }

    public function test_filial_coberta_usa_acesso_recursos_e_limites_da_matriz_com_uso_por_unidade(): void
    {
        $pro = $this->plano('Pro', '299.90', ['features' => ['advanced_reports'], 'max_barbers' => 2]);
        $basico = $this->plano('Basico', '99.90', ['allow_online_payments' => false]);
        $this->assinatura($this->tenant, $pro);
        $this->filial->update(['saas_plan_id' => $basico->id]);
        $filial = $this->cobrir();

        $this->assertSame($pro->id, PlanFeatureManager::for($filial)->plan()?->id);
        $this->assertTrue($filial->hasFeature('advanced_reports'));
        $this->assertTrue($filial->hasFeature('online_payments'));
        $this->assertTrue(SubscriptionGate::for($filial)->allowsPlatformAccess());

        // Dois profissionais na matriz não ocupam vagas da filial.
        $this->garantirBarbeiro('b1');
        $this->garantirBarbeiro('b2');
        app(CurrentTenant::class)->run($filial, fn () => $this->assertTrue(UsageLimitManager::for($filial)->canCreate('barbers')));
        $this->assertFalse(UsageLimitManager::for($this->tenant->refresh())->canCreate('barbers'));
        $this->assertSame(2, Barbeiro::count());
    }

    public function test_matriz_em_atraso_alem_da_tolerancia_ou_suspensa_bloqueia_a_filial(): void
    {
        $pro = $this->plano('Pro', '199.90');
        $sub = $this->assinatura($this->tenant, $pro, ['status' => SaasSubscriptionStatus::PastDue, 'grace_period_ends_at' => now()->addDays(2)]);
        $filial = $this->cobrir();

        // Dentro da tolerância da matriz: filial acessa, com aviso.
        $this->assertTrue(SubscriptionGate::for($filial)->allowsPlatformAccess());
        $this->assertSame('past_due_grace', SubscriptionGate::for($filial)->situacao()['reason']);

        $sub->update(['grace_period_ends_at' => now()->subMinute()]);
        $this->assertFalse(SubscriptionGate::for($filial)->allowsPlatformAccess());

        $this->comoTenant($filial);
        $this->atuarComoDono($filial);
        $this->getJson('/api/barbeiros')->assertForbidden()->assertJsonPath('code', 'subscription_inactive');
        $this->getJson('/api/billing/status')->assertOk()
            ->assertJsonPath('access', false)
            ->assertJsonPath('reason', 'past_due')
            ->assertJsonPath('coberta', 'Navalha Matriz');

        $sub->update(['status' => SaasSubscriptionStatus::Suspended, 'suspension_reason' => 'financial']);
        $this->assertFalse(SubscriptionGate::for($filial)->allowsPlatformAccess());
    }

    public function test_sem_assinatura_da_matriz_a_filial_fica_bloqueada_e_sem_plano(): void
    {
        $this->filial->update(['saas_plan_id' => $this->plano('Antigo', '99.90')->id]);
        $filial = $this->cobrir();

        $this->assertFalse(SubscriptionGate::for($filial)->allowsPlatformAccess());
        $this->assertNull(PlanFeatureManager::for($filial)->plan());
    }

    public function test_gerenciada_sem_assinatura_nunca_volta_ao_acesso_gratis(): void
    {
        $this->filial->forceFill(['saas_gerenciado_em' => now()->subMonth()])->save();
        $this->assertFalse(SubscriptionGate::for($this->filial->refresh())->allowsPlatformAccess());

        // Quem nunca entrou na cobrança continua como antes.
        $independente = $this->criarTenant('solo', 'solo');
        $this->assertTrue(SubscriptionGate::for($independente)->allowsPlatformAccess());
    }

    public function test_filial_coberta_nao_contrata_nem_troca_plano(): void
    {
        $pro = $this->plano('Pro', '199.90');
        $max = $this->plano('Max', '299.90');
        $this->assinatura($this->tenant, $pro);
        $filial = $this->cobrir();
        $billing = app(SaasBillingManager::class);

        foreach ([
            fn () => $billing->subscribe($filial, $max),
            fn () => $billing->grantTrial($filial, $max, 7),
            fn () => $billing->changePlan($filial, $max),
            fn () => $billing->scheduleDowngrade($filial, $pro),
            fn () => $billing->definirPrecoCombinado($filial, 150.0, 'Desconto da rede'),
        ] as $acao) {
            try {
                $acao();
                $this->fail('A ação deveria ser recusada para a filial coberta.');
            } catch (\RuntimeException $e) {
                $this->assertSame('Esta unidade é paga pela matriz da rede.', $e->getMessage());
            }
        }

        $this->comoTenant($filial);
        $this->atuarComoDono($filial);
        $this->getJson('/api/billing/plans')->assertOk()
            ->assertJsonPath('blocked.reason', 'covered')
            ->assertJsonPath('blocked.message', 'Esta unidade é paga pela matriz Navalha Matriz. A troca de plano é feita na matriz.');
        $this->postJson('/api/billing/plan', ['saasPlanId' => $max->id])->assertUnprocessable()->assertJsonPath('code', 'covered');

        $this->admin();
        $this->postJson("/api/platform/tenants/{$filial->id}/subscription", ['saasPlanId' => $max->id])->assertUnprocessable();
        $this->assertSame(0, SaasSubscription::where('tenant_id', $filial->id)->count());
    }

    public function test_cobrir_encerra_a_assinatura_propria_e_cancela_as_cobrancas_em_aberto(): void
    {
        Http::fake(['*/subscriptions/sub_filial' => Http::response(['deleted' => true, 'id' => 'sub_filial'], 200)]);
        $pro = $this->plano('Pro', '199.90');
        $this->assinatura($this->tenant, $pro);
        $propria = $this->assinatura($this->filial, $pro);
        $fatura = SaasInvoice::create([
            'tenant_id' => $this->filial->id, 'saas_subscription_id' => $propria->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_f1', 'amount' => '199.90', 'status' => 'pending', 'due_at' => now()->addDays(3),
        ]);
        $this->admin();

        $this->postJson($this->url(), ['cobrir' => true])->assertOk()
            ->assertJsonPath('unidadesLista.0.nome', 'Navalha Centro')
            ->assertJsonPath('unidadesLista.0.coberta', true)
            ->assertJsonPath('unidadesLista.0.assinaturaPropria', null)
            ->assertJsonPath('unidadesLista.1.coberta', false);

        Http::assertSent(fn ($r) => $r->method() === 'DELETE' && str_ends_with($r->url(), '/subscriptions/sub_filial'));
        $filial = $this->filial->refresh();
        $this->assertSame($this->tenant->id, $filial->saas_billing_owner_id);
        $this->assertNotNull($filial->saas_gerenciado_em);
        $propria->refresh();
        $this->assertNotNull($propria->ended_at);
        $this->assertSame(SaasSubscriptionStatus::Canceled, $propria->status);
        $this->assertSame('cancelled', $fatura->refresh()->status->value);
        $this->assertTrue(PlatformAuditLog::where('action', 'organization_unit_covered')->where('target_id', $filial->id)->exists());
        $this->assertTrue(SubscriptionGate::for($filial)->allowsPlatformAccess());

        $this->getJson("/api/platform/tenants/{$filial->id}")->assertOk()
            ->assertJsonPath('cobertaPor.nome', 'Navalha Matriz')
            ->assertJsonPath('subscription', null);
    }

    public function test_cobrir_com_o_asaas_recusando_nao_muda_nada(): void
    {
        Http::fake(['*/subscriptions/sub_filial' => Http::response(['errors' => [['code' => 'internal']]], 500)]);
        $pro = $this->plano('Pro', '199.90');
        $this->assinatura($this->tenant, $pro);
        $propria = $this->assinatura($this->filial, $pro);
        $this->admin();

        $this->postJson($this->url(), ['cobrir' => true])->assertUnprocessable()->assertJsonValidationErrorFor('cobertura');

        $this->assertNull($this->filial->refresh()->saas_billing_owner_id);
        $this->assertNull($this->filial->saas_gerenciado_em);
        $this->assertNull($propria->refresh()->ended_at);
        $this->assertSame(SaasSubscriptionStatus::Active, $propria->status);
    }

    public function test_regras_para_cobrir(): void
    {
        $this->admin();
        // Matriz sem assinatura não paga ninguém.
        $this->postJson($this->url(), ['cobrir' => true])->assertUnprocessable();
        $this->assertNull($this->filial->refresh()->saas_billing_owner_id);

        $this->assinatura($this->tenant, $this->plano('Pro', '199.90'));
        // A matriz não cobre a si mesma.
        $this->postJson("/api/platform/organizations/{$this->rede->id}/units/{$this->tenant->id}/cobertura", ['cobrir' => true])
            ->assertUnprocessable();
        // Unidade de outra rede (ou independente) não é desta rede.
        $fora = $this->criarTenant('fora', 'fora');
        $this->postJson("/api/platform/organizations/{$this->rede->id}/units/{$fora->id}/cobertura", ['cobrir' => true])->assertNotFound();
        // Filial sem assinatura própria: só passa a ser coberta.
        $this->postJson($this->url(), ['cobrir' => true])->assertOk();
        $this->assertTrue($this->filial->refresh()->coberta());
        // De novo: já coberta.
        $this->postJson($this->url(), ['cobrir' => true])->assertUnprocessable();
    }

    public function test_descobrir_exige_o_plano_e_cria_a_assinatura_propria_sem_teste(): void
    {
        $this->assinatura($this->tenant, $this->plano('Pro', '199.90'));
        $gratis = $this->plano('Free', '0.00');
        $filial = $this->cobrir();
        $this->admin();

        $this->postJson($this->url(), ['cobrir' => false])->assertUnprocessable()->assertJsonValidationErrorFor('saasPlanId');
        $this->assertTrue($filial->refresh()->coberta());

        $this->postJson($this->url(), ['cobrir' => false, 'saasPlanId' => $gratis->id])->assertOk()
            ->assertJsonPath('unidadesLista.0.coberta', false)
            ->assertJsonPath('unidadesLista.0.assinaturaPropria', 'active');

        $filial->refresh();
        $this->assertFalse($filial->coberta());
        $this->assertNotNull($filial->saas_gerenciado_em);
        $sub = $filial->currentSaasSubscription();
        $this->assertSame($gratis->id, $sub->saas_plan_id);
        $this->assertNull($sub->trial_ends_at);
        $this->assertTrue(PlatformAuditLog::where('action', 'organization_unit_uncovered')->where('target_id', $filial->id)->exists());
        $this->assertTrue(SubscriptionGate::for($filial)->allowsPlatformAccess());
    }

    public function test_unidade_coberta_nao_sai_da_rede_e_a_matriz_nao_troca(): void
    {
        $this->assinatura($this->tenant, $this->plano('Pro', '199.90'));
        $this->cobrir();
        $this->admin();

        $this->deleteJson("/api/platform/organizations/{$this->rede->id}/units/{$this->filial->id}")
            ->assertUnprocessable()->assertJsonPath('errors.tenantId.0', 'Esta unidade é paga pela matriz. Tire a cobertura antes de tirá-la da rede.');
        $this->patchJson("/api/platform/organizations/{$this->rede->id}", ['matrizId' => $this->filial->id])
            ->assertUnprocessable()->assertJsonValidationErrorFor('matrizId');

        $this->assertSame($this->rede->id, $this->filial->refresh()->organization_id);
        $this->assertSame($this->tenant->id, $this->rede->refresh()->primary_tenant_id);
    }

    public function test_filial_nao_ve_as_faturas_nem_o_valor_da_matriz(): void
    {
        $pro = $this->plano('Pro', '199.90');
        $subMatriz = $this->assinatura($this->tenant, $pro, ['contracted_price' => '349.90']);
        SaasInvoice::create([
            'tenant_id' => $this->tenant->id, 'saas_subscription_id' => $subMatriz->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_m1', 'amount' => '349.90', 'status' => 'pending', 'due_at' => now()->addDays(3),
        ]);
        $filial = $this->cobrir();

        $this->comoTenant($filial);
        $this->atuarComoDono($filial);
        $resposta = $this->getJson('/api/billing')->assertOk()
            ->assertJsonPath('coberta.matrizNome', 'Navalha Matriz')
            ->assertJsonPath('subscription', null)
            ->assertJsonPath('invoices', [])
            ->assertJsonPath('plan.valorCombinado', false);
        $this->assertStringNotContainsString('349.90', $resposta->getContent());
        $this->getJson('/api/billing/invoices')->assertOk()->assertJsonPath('data', []);

        $this->comoTenant($this->tenant);
        $this->atuarComoDono();
        $this->getJson('/api/billing')->assertOk()
            ->assertJsonPath('coberta', null)
            ->assertJsonPath('unidadesCobertas', ['Navalha Centro']);
    }

    public function test_cobrir_procura_e_cancela_recorrencia_criada_sem_id_local(): void
    {
        Http::fake([
            '*/subscriptions?*' => Http::response(['data' => [['id' => 'sub_orfa', 'status' => 'ACTIVE', 'deleted' => false]]], 200),
            '*/subscriptions/sub_orfa' => Http::response(['deleted' => true, 'id' => 'sub_orfa'], 200),
        ]);
        $pro = $this->plano('Pro', '199.90');
        $this->assinatura($this->tenant, $pro);
        $propria = $this->assinatura($this->filial, $pro, ['provider_subscription_id' => null, 'remote_setup_error' => 'creation_failed:timeout']);
        $this->admin();

        $this->postJson($this->url(), ['cobrir' => true])->assertOk();

        Http::assertSent(fn ($r) => $r->method() === 'DELETE' && str_ends_with($r->url(), '/subscriptions/sub_orfa'));
        $this->assertNotNull($propria->refresh()->ended_at);
    }

    public function test_cancelamento_sem_resposta_que_ja_apagou_a_recorrencia_conta_como_feito(): void
    {
        Http::fake(function ($r) {
            return $r->method() === 'DELETE'
                ? Http::response(['errors' => [['code' => 'timeout']]], 504)
                : Http::response(['errors' => [['code' => 'not_found']]], 404);
        });
        $pro = $this->plano('Pro', '199.90');
        $this->assinatura($this->tenant, $pro);
        $propria = $this->assinatura($this->filial, $pro);
        $this->admin();

        $this->postJson($this->url(), ['cobrir' => true])->assertOk();
        $this->assertTrue($this->filial->refresh()->coberta());
        $this->assertNotNull($propria->refresh()->ended_at);
    }

    public function test_assinatura_encerrada_pela_cobertura_nao_ganha_recorrencia_depois(): void
    {
        $pro = $this->plano('Pro', '199.90');
        $this->assinatura($this->tenant, $pro);
        $propria = $this->assinatura($this->filial, $pro, ['provider_subscription_id' => null, 'ended_at' => now(), 'status' => SaasSubscriptionStatus::Canceled]);
        $this->cobrir();

        // Um job de fim de trial atrasado não cria nada no Asaas (preventStrayRequests).
        app(SaasBillingManager::class)->ensureRemoteSubscription($this->filial, $pro, $propria);
        $this->assertNull($propria->refresh()->provider_subscription_id);
    }

    public function test_descobrir_para_plano_pago_exige_cpf_ou_cnpj_da_unidade(): void
    {
        $this->assinatura($this->tenant, $this->plano('Pro', '199.90'));
        $pago = $this->plano('Basico', '99.90');
        $filial = $this->cobrir();
        $this->admin();

        $this->postJson($this->url(), ['cobrir' => false, 'saasPlanId' => $pago->id])
            ->assertUnprocessable()->assertJsonValidationErrorFor('cobertura');
        $this->assertTrue($filial->refresh()->coberta());
        $this->assertSame(0, SaasSubscription::where('tenant_id', $filial->id)->count());
    }

    public function test_matriz_que_paga_filiais_nao_troca_de_plano_sozinha(): void
    {
        $pro = $this->plano('Pro', '199.90');
        $gratis = $this->plano('Free', '0.00');
        $this->assinatura($this->tenant, $pro);
        $this->cobrir();

        $this->atuarComoDono();
        $this->getJson('/api/billing/plans')->assertOk()->assertJsonPath('blocked.reason', 'network_payer');
        $this->postJson('/api/billing/plan', ['saasPlanId' => $gratis->id])->assertUnprocessable();
        $this->assertSame($pro->id, $this->tenant->currentSaasSubscription()->saas_plan_id);
    }

    public function test_cobertura_lida_do_banco_mesmo_com_model_antigo(): void
    {
        $max = $this->plano('Max', '299.90');
        $antigo = Tenant::find($this->filial->id);
        $this->cobrir();

        $this->expectExceptionMessage('Esta unidade é paga pela matriz da rede.');
        app(SaasBillingManager::class)->grantTrial($antigo, $max, 7);
    }
}
