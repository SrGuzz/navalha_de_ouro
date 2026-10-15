<?php

namespace Tests\Feature;

use App\Enums\SaasInvoiceStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Events\SaasInvoicePaid;
use App\Events\SaasSubscriptionActivated;
use App\Events\SaasSubscriptionCancelled;
use App\Events\SaasSubscriptionCreated;
use App\Jobs\ReconcileSaasInvoice;
use App\Jobs\ReconcileSaasSubscriptionInvoices;
use App\Models\SaasBillingProfile;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use App\Support\SaasBilling\SaasBillingManager;
use App\Support\SaasBilling\SaasInvoiceRegistrar;
use App\Support\SaasBilling\SaasSubscriptionSynchronizer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Fase K — Ativação da cobrança recorrente do SaaS Billing. Cobre: gatilho no
 * subscribe do plano pago, valor SEMPRE do SaasPlan, reuso do customer,
 * idempotência (double-submit / retry / crash), concorrência (lock), remote-first
 * com auditoria de desync, conversão trial→pago via webhook, registrar único de
 * fatura (sem duplicar) e reconciliação da assinatura recorrente.
 */
class SaasRecurringBillingTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('saas_billing.provider', 'asaas');
        config()->set('saas_billing.asaas.environment', 'sandbox');
        config()->set('saas_billing.asaas.api_key', 'PLAT_KEY');
        config()->set('saas_billing.asaas.webhook_token', 'SAASWH');
        config()->set('onboarding.fallback_trial_days', 7);
        // O Asaas só emite cobrança com CPF/CNPJ do titular.
        $this->tenant->update(['cnpj' => '11222333000181']);

        // Fake PARCIAL: intercepta só os eventos de domínio SaaS (isola os
        // listeners e permite assertDispatched), preservando os eventos de MODELO
        // (creating do HasStringId gera o ULID) — um Event::fake() total quebraria
        // a geração de id.
        Event::fake([
            SaasSubscriptionCreated::class,
            SaasSubscriptionCancelled::class,
            SaasSubscriptionActivated::class,
            SaasInvoicePaid::class,
        ]);
    }

    private function planoPago(string $preco = '129.90', int $trialDays = 0): SaasPlan
    {
        return SaasPlan::create([
            'nome' => 'Pro', 'slug' => 'pro-'.uniqid(), 'preco' => $preco, 'billing_interval' => 'monthly',
            'trial_days' => $trialDays, 'allow_custom_whatsapp' => false, 'allow_online_payments' => true,
            'features' => [], 'ativo' => true,
        ]);
    }

    private function planoGratis(): SaasPlan
    {
        return SaasPlan::create([
            'nome' => 'Free', 'slug' => 'free-'.uniqid(), 'preco' => '0.00', 'billing_interval' => 'monthly',
            'trial_days' => 0, 'allow_custom_whatsapp' => false, 'allow_online_payments' => false,
            'features' => [], 'ativo' => true,
        ]);
    }

    /** Fake do fluxo remoto: cria customer + assinatura; "find" retorna vazio. */
    private function fakeProviderCriaAssinatura(string $subId = 'sub_remota'): void
    {
        Http::fake([
            '*/customers' => Http::response(['id' => 'cus_1'], 200),
            '*/subscriptions/*/payments' => Http::response(['data' => []], 200),
            '*/subscriptions*' => function ($request) use ($subId) {
                if ($request->method() === 'GET') {
                    if (preg_match('~/subscriptions/[^/?]+$~', $request->url())) {
                        return Http::response(['id' => $subId, 'status' => 'ACTIVE', 'value' => 129.90], 200);
                    }

                    return Http::response(['data' => []], 200); // find: não existe ainda
                }

                return Http::response(['id' => $subId, 'status' => 'ACTIVE'], 200); // create
            },
        ]);
    }

    /** `trialEncerrado`: o trial já terminou (é quando a recorrência remota pode nascer). */
    private function assinaturaTrial(Tenant $tenant, SaasPlan $plano, ?string $subId = null, bool $trialEncerrado = false): SaasSubscription
    {
        $fim = $trialEncerrado ? now()->subHour() : now()->addDays(7);

        return SaasSubscription::create([
            'tenant_id' => $tenant->id, 'saas_plan_id' => $plano->id, 'provider' => 'asaas',
            'provider_subscription_id' => $subId, 'status' => SaasSubscriptionStatus::Trialing,
            'trial_ends_at' => $fim, 'current_period_end' => $fim,
        ]);
    }

    private function postsDeAssinatura(): int
    {
        return collect(Http::recorded())->filter(fn ($par) => $par[0]->method() === 'POST' && str_ends_with($par[0]->url(), '/subscriptions'))->count();
    }

    // ---- 1. Gatilho: com trial, nada é criado no provider durante o trial ----

    public function test_subscribe_de_plano_pago_com_trial_nao_cria_assinatura_remota_nem_cobranca(): void
    {
        $this->fakeProviderCriaAssinatura('sub_remota');
        $plano = $this->planoPago(); // sem trial próprio → trial de fallback (7 dias)

        $sub = app(SaasBillingManager::class)->subscribe($this->tenant, $plano);

        $this->assertSame(SaasSubscriptionStatus::Trialing, $sub->status);
        $this->assertNull($sub->provider_subscription_id);
        $this->assertSame(0, $this->postsDeAssinatura());
        $this->assertDatabaseHas('saas_billing_audit_logs', ['saas_subscription_id' => $sub->id, 'event' => 'remote_subscription_deferred_until_trial_end']);
        $this->assertSame(0, SaasInvoice::where('saas_subscription_id', $sub->id)->count());
    }

    public function test_subscribe_de_plano_pago_sem_trial_cria_assinatura_remota_na_hora(): void
    {
        config()->set('onboarding.fallback_trial_days', 0);
        $this->fakeProviderCriaAssinatura('sub_remota');
        $plano = $this->planoPago();

        $sub = app(SaasBillingManager::class)->subscribe($this->tenant, $plano);

        $this->assertSame('sub_remota', $sub->provider_subscription_id);
        $this->assertNull($sub->trial_ends_at);
        Http::assertSent(fn ($req) => $req->method() === 'POST' && str_ends_with($req->url(), '/subscriptions')
            && data_get($req->data(), 'nextDueDate') === $sub->current_period_end->toDateString());
    }

    // ---- 2. Fim do trial: o ciclo de vida cria a recorrência, vencendo hoje --

    public function test_fim_do_trial_cria_recorrencia_com_valor_ciclo_e_vencimento_hoje(): void
    {
        $this->fakeProviderCriaAssinatura('sub_pos_trial');
        $plano = $this->planoPago('129.90');
        $sub = app(SaasBillingManager::class)->subscribe($this->tenant, $plano);
        $this->assertSame(0, $this->postsDeAssinatura());

        $this->travelTo($sub->trial_ends_at->copy()->addHours(2));
        $this->artisan('saas:process-subscription-lifecycle')->assertSuccessful();

        $sub->refresh();
        $this->assertSame('sub_pos_trial', $sub->provider_subscription_id);
        $this->assertSame(SaasSubscriptionStatus::PastDue, $sub->status); // aguardando o 1º pagamento, dentro do grace
        $this->assertSame((int) now()->format('d'), $sub->billing_anchor_day);
        Http::assertSent(function ($req) use ($plano, $sub) {
            if ($req->method() !== 'POST' || ! str_ends_with($req->url(), '/subscriptions')) {
                return false;
            }
            $d = $req->data();

            return abs(((float) data_get($d, 'value')) - 129.90) < 0.001
                && data_get($d, 'billingType') === 'PIX'
                && data_get($d, 'cycle') === $plano->billingInterval()->asaasCycle()
                && data_get($d, 'nextDueDate') === now()->toDateString()
                && data_get($d, 'externalReference') === $sub->id;
        });
        $this->assertSame(1, $this->postsDeAssinatura());
    }

    public function test_fim_do_trial_de_plano_gratis_nao_cria_cobranca(): void
    {
        Http::fake();
        $plano = $this->planoGratis();
        $sub = SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $plano->id, 'provider' => 'asaas',
            'status' => SaasSubscriptionStatus::Trialing, 'trial_ends_at' => now()->subHour(), 'current_period_end' => now()->subHour(),
        ]);

        $this->artisan('saas:process-subscription-lifecycle')->assertSuccessful();

        $this->assertNull($sub->refresh()->provider_subscription_id);
        Http::assertNothingSent();
    }

    // ---- 3. Plano grátis NÃO cria assinatura remota --------------------------

    public function test_plano_gratis_nao_cria_assinatura_remota(): void
    {
        Http::fake();
        $plano = $this->planoGratis();

        $sub = app(SaasBillingManager::class)->subscribe($this->tenant, $plano);

        $this->assertNull($sub->provider_subscription_id);
        $this->assertSame(SaasSubscriptionStatus::Active, $sub->status); // grátis já ativa
        Http::assertNothingSent();
    }

    // ---- 4. Criar a remota NÃO ativa a assinatura local ----------------------

    public function test_criar_remota_nao_ativa_local(): void
    {
        $this->fakeProviderCriaAssinatura();
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, trialEncerrado: true);

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $plano, $sub);

        // Remota criada, mas a local NÃO virou active só por isso (segue o pagamento).
        $sub->refresh();
        $this->assertNotNull($sub->provider_subscription_id);
        $this->assertSame(SaasSubscriptionStatus::Trialing, $sub->status);
    }

    public function test_contratar_plano_pago_durante_trial_adia_recorrencia_para_o_fim_do_trial(): void
    {
        $this->fakeProviderCriaAssinatura('sub_trial_convertido');
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano);

        $resultado = app(SaasBillingManager::class)->changePlan($this->tenant, $plano);

        $this->assertSame($sub->id, $resultado->id);
        $this->assertNull($resultado->provider_subscription_id);
        $this->assertSame(SaasSubscriptionStatus::Trialing, $resultado->status);
        $this->assertSame(0, $this->postsDeAssinatura());
    }

    public function test_trial_gratis_convertido_em_plano_pago_cria_recorrencia_so_no_fim_do_trial(): void
    {
        $this->fakeProviderCriaAssinatura('sub_upgrade');
        $gratis = $this->planoGratis();
        $pago = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $gratis);

        $resultado = app(SaasBillingManager::class)->changePlan($this->tenant, $pago);
        $this->assertSame($pago->id, $resultado->saas_plan_id);
        $this->assertNull($resultado->provider_subscription_id);

        $this->travelTo($sub->trial_ends_at->copy()->addMinutes(5));
        $this->artisan('saas:process-subscription-lifecycle')->assertSuccessful();

        $this->assertSame('sub_upgrade', $sub->refresh()->provider_subscription_id);
    }

    public function test_trial_encerrado_com_plano_pago_contratado_cria_recorrencia_na_hora(): void
    {
        $this->fakeProviderCriaAssinatura('sub_convertido_pos_trial');
        $plano = $this->planoPago();
        $this->assinaturaTrial($this->tenant, $plano, trialEncerrado: true);

        $resultado = app(SaasBillingManager::class)->changePlan($this->tenant, $plano);

        $this->assertSame('sub_convertido_pos_trial', $resultado->provider_subscription_id);
    }

    // ---- 5. Idempotência: 2ª chamada não cria outra remota -------------------

    public function test_idempotencia_nao_duplica_remota_em_double_submit(): void
    {
        $this->fakeProviderCriaAssinatura('sub_1');
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, trialEncerrado: true);
        $manager = app(SaasBillingManager::class);

        $manager->ensureRemoteSubscription($this->tenant, $plano, $sub);
        $manager->ensureRemoteSubscription($this->tenant, $plano, $sub->fresh());

        $this->assertSame('sub_1', $sub->fresh()->provider_subscription_id);
        // A 2ª chamada confirma o id existente → só 1 POST /subscriptions no total.
        $this->assertSame(1, Http::recorded(fn ($req) => $req->method() === 'POST' && str_ends_with($req->url(), '/subscriptions'))->count());
    }

    // ---- 6. Idempotência contra retry/crash: reaproveita a remota existente --

    public function test_retry_reaproveita_remota_via_external_reference(): void
    {
        Http::fake([
            '*/customers' => Http::response(['id' => 'cus_1'], 200),
            '*/subscriptions*' => function ($request) {
                if ($request->method() === 'GET') {
                    return Http::response(['data' => [['id' => 'sub_existente', 'status' => 'ACTIVE']]], 200);
                }

                return Http::response(['id' => 'sub_NOVA_NAO_DEVERIA', 'status' => 'ACTIVE'], 200);
            },
        ]);
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, trialEncerrado: true);

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $plano, $sub);

        $this->assertSame('sub_existente', $sub->fresh()->provider_subscription_id);
        Http::assertNotSent(fn ($req) => $req->method() === 'POST' && str_ends_with($req->url(), '/subscriptions'));
        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'saas_subscription_id' => $sub->id, 'event' => 'remote_subscription_created',
        ]);
    }

    // ---- 6b. NÃO reaproveita remota cancelada: recria e audita --------------

    public function test_nao_reaproveita_remota_cancelada_e_recria(): void
    {
        Http::fake([
            '*/customers' => Http::response(['id' => 'cus_1'], 200),
            '*/subscriptions*' => function ($request) {
                if ($request->method() === 'GET') {
                    // Existe uma remota com o mesmo externalReference, porém CANCELADA.
                    return Http::response(['data' => [
                        ['id' => 'sub_cancelada', 'status' => 'INACTIVE', 'deleted' => true],
                    ]], 200);
                }

                return Http::response(['id' => 'sub_nova', 'status' => 'ACTIVE'], 200);
            },
        ]);
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, trialEncerrado: true);

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $plano, $sub);

        // Recriou (nova ativa) em vez de ressuscitar a cancelada.
        $this->assertSame('sub_nova', $sub->fresh()->provider_subscription_id);
        Http::assertSent(fn ($req) => $req->method() === 'POST' && str_ends_with($req->url(), '/subscriptions'));
        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'saas_subscription_id' => $sub->id, 'event' => 'remote_subscription_stale_ignored',
        ]);
        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'saas_subscription_id' => $sub->id, 'event' => 'remote_subscription_created',
        ]);
    }

    // ---- 7. Persiste provider_subscription_id e provider_customer_id ---------

    public function test_persiste_ids_do_provider_no_sucesso(): void
    {
        $this->fakeProviderCriaAssinatura('sub_ok');
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, trialEncerrado: true);

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $plano, $sub);

        $sub->refresh();
        $this->assertSame('sub_ok', $sub->provider_subscription_id);
        $this->assertSame('cus_1', $sub->provider_customer_id);
        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'saas_subscription_id' => $sub->id, 'event' => 'remote_subscription_created',
        ]);
    }

    // ---- 8. Reuso do customer (SaasBillingProfile) --------------------------

    public function test_reutiliza_customer_persistido_sem_recriar(): void
    {
        SaasBillingProfile::create([
            'tenant_id' => $this->tenant->id, 'provider' => 'asaas', 'provider_customer_id' => 'cus_existente',
        ]);
        $this->fakeProviderCriaAssinatura('sub_x');
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, trialEncerrado: true);

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $plano, $sub);

        $this->assertSame('cus_existente', $sub->fresh()->provider_customer_id);
        Http::assertNotSent(fn ($req) => str_ends_with($req->url(), '/customers')); // não recriou
    }

    // ---- 9. Falha na criação remota NÃO derruba a assinatura local ----------

    public function test_falha_remota_mantem_local_e_audita(): void
    {
        Http::fake([
            '*/customers' => Http::response(['id' => 'cus_1'], 200),
            '*/subscriptions*' => function ($request) {
                if ($request->method() === 'GET') {
                    return Http::response(['data' => []], 200);
                }

                return Http::response(['errors' => [['code' => 'invalid', 'description' => 'x']]], 400);
            },
        ]);
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, trialEncerrado: true);

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $plano, $sub);

        $sub->refresh();
        $this->assertNull($sub->provider_subscription_id);
        $this->assertSame(SaasSubscriptionStatus::Trialing, $sub->status);
        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'saas_subscription_id' => $sub->id, 'event' => 'remote_subscription_creation_failed',
        ]);
    }

    // ---- 10. Remote-first: remoto criado + local falha → desync -------------

    public function test_remoto_criado_local_falha_gera_desync(): void
    {
        $outroTenant = $this->criarTenant('tenant-dup', 'tenantdup');
        // Ocupa a chave única (provider, provider_subscription_id) com 'dup_1'.
        SaasSubscription::create([
            'tenant_id' => $outroTenant->id, 'saas_plan_id' => $this->planoPago()->id, 'provider' => 'asaas',
            'provider_subscription_id' => 'dup_1', 'status' => SaasSubscriptionStatus::Canceled,
        ]);
        // O provider "cria" retornando o MESMO id → viola a unique no update local.
        $this->fakeProviderCriaAssinatura('dup_1');
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, trialEncerrado: true);

        try {
            app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $plano, $sub);
            $this->fail('Esperava exceção na persistência local.');
        } catch (\Throwable) {
            // esperado
        }

        $this->assertNull($sub->fresh()->provider_subscription_id); // local não gravou
        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'saas_subscription_id' => $sub->id, 'event' => 'subscription_activation_desync',
        ]);
    }

    // ---- 11. Concorrência: sem o lock, é no-op ------------------------------

    public function test_lock_ocupado_nao_cria_remota(): void
    {
        $this->fakeProviderCriaAssinatura('sub_1');
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, trialEncerrado: true);

        $lock = Cache::lock('saas-remote-subscription:'.$sub->id, 30);
        $this->assertTrue($lock->get()); // outra "requisição" segura o lock

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $plano, $sub);

        $lock->release();
        $this->assertNull($sub->fresh()->provider_subscription_id);
        Http::assertNotSent(fn ($req) => $req->method() === 'POST' && str_ends_with($req->url(), '/subscriptions'));
    }

    // ---- 12. Conversão trial→pago pelo webhook da 1ª cobrança ---------------

    public function test_webhook_da_primeira_cobranca_converte_trial_em_ativo(): void
    {
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, 'sub_1');

        $payload = [
            'id' => 'evt_1', 'event' => 'PAYMENT_RECEIVED',
            'payment' => ['id' => 'pay_1', 'subscription' => 'sub_1', 'value' => 129.90, 'dueDate' => now()->toDateString()],
        ];
        $this->postJson('/api/webhooks/saas-billing/asaas', $payload, ['asaas-access-token' => 'SAASWH'])->assertOk();

        $this->assertSame(SaasSubscriptionStatus::Active, $sub->refresh()->status);
        $this->assertSame(1, SaasInvoice::where('provider_payment_id', 'pay_1')->count());
        $this->assertSame(SaasInvoiceStatus::Paid, SaasInvoice::where('provider_payment_id', 'pay_1')->first()->status);
        Event::assertDispatched(SaasInvoicePaid::class);
    }

    // ---- 13. Registrar único: webhook não duplica fatura --------------------

    public function test_registrar_nao_duplica_fatura(): void
    {
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, 'sub_1');
        $registrar = app(SaasInvoiceRegistrar::class);

        $a = $registrar->upsertPendente($sub, 'pay_1', 129.90, now()->toDateString());
        $b = $registrar->upsertPendente($sub, 'pay_1', 129.90, now()->toDateString());

        $this->assertSame($a->id, $b->id);
        $this->assertSame(1, SaasInvoice::where('provider_payment_id', 'pay_1')->count());
    }

    // ---- 14. Reconciliação da assinatura cria faturas faltantes ------------

    public function test_reconcilia_assinatura_cria_faturas_faltantes(): void
    {
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, 'sub_1');
        // Uma fatura já existe; a outra veio só do provider (webhook de criação perdido).
        SaasInvoice::create([
            'tenant_id' => $sub->tenant_id, 'saas_subscription_id' => $sub->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_existente', 'amount' => '129.90', 'status' => 'pending',
        ]);
        Http::fake([
            '*/subscriptions/sub_1/payments' => Http::response(['data' => [
                ['id' => 'pay_existente', 'value' => 129.90, 'dueDate' => now()->toDateString(), 'status' => 'PENDING'],
                ['id' => 'pay_nova', 'value' => 129.90, 'dueDate' => now()->addMonth()->toDateString(), 'status' => 'PENDING'],
            ]], 200),
        ]);

        $novas = app(SaasBillingManager::class)->reconcileSubscriptionInvoices(
            $sub, app(SaasInvoiceRegistrar::class), app(SaasSubscriptionSynchronizer::class)
        );

        $this->assertSame(1, $novas);
        $this->assertSame(1, SaasInvoice::where('provider_payment_id', 'pay_nova')->count());
        $this->assertSame(2, SaasInvoice::where('saas_subscription_id', $sub->id)->count());
    }

    // ---- 15. Reconciliação aplica status (RECEIVED → paga + ativa) ----------

    public function test_reconciliacao_aplica_status_pago(): void
    {
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, 'sub_1');
        Http::fake([
            '*/subscriptions/sub_1/payments' => Http::response(['data' => [
                ['id' => 'pay_paga', 'value' => 129.90, 'dueDate' => now()->toDateString(), 'status' => 'RECEIVED'],
            ]], 200),
        ]);

        app(SaasBillingManager::class)->reconcileSubscriptionInvoices(
            $sub, app(SaasInvoiceRegistrar::class), app(SaasSubscriptionSynchronizer::class)
        );

        $this->assertSame(SaasInvoiceStatus::Paid, SaasInvoice::where('provider_payment_id', 'pay_paga')->first()->status);
        $this->assertSame(SaasSubscriptionStatus::Active, $sub->refresh()->status);
    }

    // ---- 16. Reconciliação: falha de consulta não decide nada --------------

    public function test_reconciliacao_falha_de_consulta_nao_cria_nada(): void
    {
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, 'sub_1');
        Http::fake(['*/subscriptions/sub_1/payments' => Http::response([], 500)]);

        $novas = app(SaasBillingManager::class)->reconcileSubscriptionInvoices(
            $sub, app(SaasInvoiceRegistrar::class), app(SaasSubscriptionSynchronizer::class)
        );

        $this->assertSame(0, $novas);
        $this->assertSame(0, SaasInvoice::where('saas_subscription_id', $sub->id)->count());
    }

    // ---- 17. Comando despacha jobs certos (faturas + assinaturas) -----------

    public function test_comando_despacha_reconciliacao_de_assinaturas_elegiveis(): void
    {
        Bus::fake();
        $plano = $this->planoPago();
        // Elegível: vigente + com provider_subscription_id.
        $sub = $this->assinaturaTrial($this->tenant, $plano, 'sub_1');
        // Fatura pendente elegível → reconciliação por fatura.
        SaasInvoice::create([
            'tenant_id' => $sub->tenant_id, 'saas_subscription_id' => $sub->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_1', 'amount' => '129.90', 'status' => 'pending',
        ]);
        // Não elegível: cancelada.
        $outro = $this->criarTenant('tenant-c', 'tenantc');
        $subCancelada = SaasSubscription::create([
            'tenant_id' => $outro->id, 'saas_plan_id' => $plano->id, 'provider' => 'asaas',
            'provider_subscription_id' => 'sub_cancel', 'status' => SaasSubscriptionStatus::Canceled,
        ]);

        $this->artisan('saas:reconcile-invoices')->assertSuccessful();

        Bus::assertDispatched(ReconcileSaasInvoice::class);
        Bus::assertDispatched(ReconcileSaasSubscriptionInvoices::class, fn ($j) => $j->subscriptionId === $sub->id);
        Bus::assertNotDispatched(ReconcileSaasSubscriptionInvoices::class, fn ($j) => $j->subscriptionId === $subCancelada->id);
    }

    // ---- 18. Cancelamento sincroniza remoto e preserva dados ----------------

    public function test_cancelamento_sincroniza_remoto_e_preserva_dados(): void
    {
        Http::fake(['*/subscriptions/sub_1' => Http::response(['deleted' => true], 200)]);
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, 'sub_1');

        app(SaasBillingManager::class)->cancel($this->tenant);

        $sub->refresh();
        $this->assertSame(SaasSubscriptionStatus::Canceled, $sub->status);
        $this->assertNotNull($sub->cancelled_at);
        $this->assertSame('sub_1', $sub->provider_subscription_id); // preservado
        Http::assertSent(fn ($req) => $req->method() === 'DELETE' && str_ends_with($req->url(), '/subscriptions/sub_1'));
    }

    // ---- 19. Assinatura já com id: confirma no provider e não recria --------

    public function test_ensure_com_id_existente_ativo_nao_recria(): void
    {
        Http::fake([
            '*/subscriptions/sub_ja_existe' => Http::response([
                'id' => 'sub_ja_existe', 'status' => 'ACTIVE', 'value' => 129.90,
            ], 200),
        ]);
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, 'sub_ja_existe');

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $plano, $sub);

        Http::assertSent(fn ($req) => $req->method() === 'GET' && str_ends_with($req->url(), '/subscriptions/sub_ja_existe'));
        Http::assertNotSent(fn ($req) => $req->method() === 'POST' && str_ends_with($req->url(), '/subscriptions'));
        $this->assertSame('sub_ja_existe', $sub->fresh()->provider_subscription_id);
    }

    public function test_ensure_repara_id_remoto_inexistente_sem_cobrar_trial_passado(): void
    {
        Http::fake([
            '*/subscriptions/sub_orfa' => Http::response([
                'errors' => [['code' => 'not_found', 'description' => 'Assinatura inexistente']],
            ], 404),
            '*/subscriptions?*' => Http::response(['data' => []], 200),
            '*/subscriptions' => Http::response(['id' => 'sub_reparada', 'status' => 'ACTIVE'], 200),
            '*/customers' => Http::response(['id' => 'cus_1'], 200),
        ]);
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, 'sub_orfa');
        $sub->update([
            'status' => SaasSubscriptionStatus::Active,
            'trial_ends_at' => now()->subMonth(),
            'current_period_end' => now()->addMonth()->startOfDay(),
        ]);

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $plano, $sub);

        $this->assertSame('sub_reparada', $sub->fresh()->provider_subscription_id);
        Http::assertSent(fn ($req) => $req->method() === 'POST'
            && str_ends_with($req->url(), '/subscriptions')
            && data_get($req->data(), 'nextDueDate') === $sub->current_period_end->toDateString());
        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'saas_subscription_id' => $sub->id, 'event' => 'remote_subscription_stale_detected',
        ]);
    }

    public function test_ensure_nao_duplica_quando_consulta_remota_falha_transitoriamente(): void
    {
        Http::fake([
            '*/subscriptions/sub_incerta' => Http::response([], 503),
        ]);
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, 'sub_incerta');

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $plano, $sub);

        $this->assertSame('sub_incerta', $sub->fresh()->provider_subscription_id);
        Http::assertNotSent(fn ($req) => $req->method() === 'POST' && str_ends_with($req->url(), '/subscriptions'));
        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'saas_subscription_id' => $sub->id, 'event' => 'remote_subscription_check_failed',
        ]);
    }

    public function test_busca_pela_referencia_sem_resposta_nao_cria_outra_recorrencia(): void
    {
        // A criação anterior pode ter dado certo no Asaas sem resposta aqui:
        // com a busca falhando, criar de novo seria cobrar em dobro.
        Http::preventStrayRequests();
        Http::fake([
            '*/customers' => Http::response(['id' => 'cus_1'], 200),
            '*/subscriptions*' => fn ($request) => $request->method() === 'GET'
                ? Http::response(['errors' => [['code' => '503']]], 503)
                : Http::response(['id' => 'sub_dupla', 'status' => 'ACTIVE'], 200),
        ]);
        $plano = $this->planoPago();
        $sub = $this->assinaturaTrial($this->tenant, $plano, trialEncerrado: true);

        app(SaasBillingManager::class)->ensureRemoteSubscription($this->tenant, $plano, $sub);

        $this->assertSame(0, $this->postsDeAssinatura());
        $sub->refresh();
        $this->assertNull($sub->provider_subscription_id);
        $this->assertStringStartsWith('creation_failed', (string) $sub->remote_setup_error);
        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'saas_subscription_id' => $sub->id, 'event' => 'remote_subscription_lookup_failed',
        ]);
    }
}
