<?php

namespace Tests\Feature;

use App\Enums\BillingInterval;
use App\Enums\SaasBillingType;
use App\Enums\SaasInvoiceStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Jobs\PrepareSaasRecurrence;
use App\Jobs\ReconcileSaasInvoice;
use App\Models\SaasBillingProfile;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use App\Support\Platform\TenantProvisioningService;
use App\Support\SaasBilling\SaasBillingManager;
use App\Support\SaasBilling\SaasSubscriptionSynchronizer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Mensalidade barbearia → plataforma no painel (Faturas): dados de cobrança,
 * forma de pagamento (cartão/PIX/boleto), recorrência remota (trial/grátis/1ª
 * cobrança), pagamento de fatura com cartão (sucesso/timeout/recusa/clique
 * duplo), histórico entre contratos, webhooks duplicados/fora de ordem,
 * aniversário do ciclo (29/30/31), acesso restrito (dono × equipe × outro
 * tenant) e ausência de dados sensíveis na API/banco.
 */
class SaasBillingSelfServiceTest extends TestCase
{
    use RefreshDatabase;

    private const CARTAO = [
        'number' => '4111 1111 1111 1111', 'holderName' => 'DONO TESTE',
        'expiryMonth' => '12', 'expiryYear' => '2031', 'ccv' => '123',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('saas_billing.provider', 'asaas');
        config()->set('saas_billing.asaas.environment', 'sandbox');
        config()->set('saas_billing.asaas.api_key', 'PLAT_KEY');
        config()->set('saas_billing.asaas.webhook_token', 'SAASWH');
        config()->set('saas_billing.grace_days', 7);
    }

    /* -------------------------------- helpers ------------------------------- */

    /**
     * Fake do Asaas por rota "MÉTODO /caminho-regex" (sem /api/v3). Rota ausente
     * responde 404 — nenhuma chamada inesperada passa despercebida como sucesso.
     *
     * @param  array<string, mixed>  $rotas
     */
    private function asaas(array $rotas): void
    {
        Http::fake(function (Request $req) use ($rotas) {
            $path = preg_replace('~^/api/v3~', '', (string) parse_url($req->url(), PHP_URL_PATH));
            foreach ($rotas as $padrao => $resposta) {
                [$metodo, $regex] = explode(' ', $padrao, 2);
                if ($req->method() === $metodo && preg_match('~^'.$regex.'$~', $path)) {
                    return is_callable($resposta) ? $resposta($req) : Http::response($resposta, 200);
                }
            }

            return Http::response(['errors' => [['code' => 'not_mocked', 'description' => $req->method().' '.$path]]], 404);
        });
    }

    private function enviadas(string $metodo, string $regex): int
    {
        return Http::recorded(fn (Request $r) => $r->method() === $metodo
            && preg_match('~^'.$regex.'$~', preg_replace('~^/api/v3~', '', (string) parse_url($r->url(), PHP_URL_PATH))))->count();
    }

    private function plano(string $preco = '129.90', string $intervalo = 'monthly'): SaasPlan
    {
        return SaasPlan::create([
            'nome' => $preco === '0.00' ? 'Free' : 'Pro', 'slug' => 'p-'.uniqid(), 'preco' => $preco, 'billing_interval' => $intervalo,
            'trial_days' => 0, 'allow_custom_whatsapp' => false, 'allow_online_payments' => true, 'features' => [], 'ativo' => true,
        ]);
    }

    private function assinatura(SaasPlan $plano, array $o = [], ?Tenant $tenant = null): SaasSubscription
    {
        return SaasSubscription::create(array_merge([
            'tenant_id' => ($tenant ?? $this->tenant)->id, 'saas_plan_id' => $plano->id, 'provider' => 'asaas',
            'status' => SaasSubscriptionStatus::Trialing, 'starts_at' => now(),
            'trial_ends_at' => now()->addDays(7), 'current_period_start' => now(), 'current_period_end' => now()->addDays(7),
        ], $o));
    }

    private function fatura(SaasSubscription $sub, string $paymentId, array $o = []): SaasInvoice
    {
        return SaasInvoice::create(array_merge([
            'tenant_id' => $sub->tenant_id, 'saas_subscription_id' => $sub->id, 'provider' => 'asaas',
            'provider_payment_id' => $paymentId, 'amount' => '129.90', 'status' => 'pending',
            'due_at' => now()->addDays(3)->startOfDay(), 'billing_type' => 'PIX',
        ], $o));
    }

    private function perfilCompleto(array $o = [], ?Tenant $tenant = null): SaasBillingProfile
    {
        return SaasBillingProfile::create(array_merge([
            'tenant_id' => ($tenant ?? $this->tenant)->id, 'provider' => 'asaas', 'provider_customer_id' => 'cus_1',
            'billing_type' => SaasBillingType::Pix, 'billing_name' => 'Dono Teste', 'billing_email' => 'dono@teste.com',
            'billing_cpf_cnpj' => '52998224725', 'billing_postal_code' => '30130000',
            'billing_address_number' => '100', 'billing_phone' => '31999998888',
        ], $o));
    }

    private function webhook(array $payload)
    {
        return $this->postJson('/api/webhooks/saas-billing/asaas', $payload, ['asaas-access-token' => 'SAASWH']);
    }

    /* ------------------------- dados de cobrança ------------------------- */

    public function test_dados_de_cobranca_validam_documento_e_nao_o_expoem(): void
    {
        $this->asaas([]);
        $this->assinatura($this->plano());
        $this->atuarComoDono();

        $this->putJson('/api/billing/profile', [
            'name' => 'Dono', 'email' => 'dono@teste.com', 'cpfCnpj' => '111.111.111-11',
            'postalCode' => '30130-000', 'addressNumber' => '10', 'phone' => '(31) 99999-8888',
        ])->assertStatus(422)->assertJsonValidationErrors('cpfCnpj');

        Bus::fake([PrepareSaasRecurrence::class]);
        $resp = $this->putJson('/api/billing/profile', [
            'name' => 'Dono Teste', 'email' => 'Dono@Teste.com', 'cpfCnpj' => '529.982.247-25',
            'postalCode' => '30130-000', 'addressNumber' => '10', 'phone' => '(31) 99999-8888',
        ])->assertOk()
            ->assertJsonPath('billingProfile.complete', true)
            ->assertJsonPath('billingProfile.document', '***.***.247-25');

        $this->assertStringNotContainsString('52998224725', $resp->getContent());
        // Cifrado no banco.
        $bruto = DB::table('saas_billing_profiles')->where('tenant_id', $this->tenant->id)->value('billing_cpf_cnpj');
        $this->assertNotSame('52998224725', $bruto);
        Bus::assertDispatched(PrepareSaasRecurrence::class);
    }

    /* ----------------------- recorrência e trial ----------------------- */

    public function test_completar_dados_cria_recorrencia_com_vencimento_no_fim_do_trial_sem_cobrar(): void
    {
        $sub = $this->assinatura($this->plano());
        $this->asaas([
            'POST /customers' => ['id' => 'cus_novo'],
            'GET /subscriptions' => ['data' => []],
            'POST /subscriptions' => ['id' => 'sub_remota', 'status' => 'ACTIVE'],
        ]);
        $this->atuarComoDono();

        $this->putJson('/api/billing/profile', [
            'name' => 'Dono Teste', 'email' => 'dono@teste.com', 'cpfCnpj' => '52998224725',
            'postalCode' => '30130000', 'addressNumber' => '10', 'phone' => '31999998888',
        ])->assertOk();

        $sub->refresh();
        $this->assertSame('sub_remota', $sub->provider_subscription_id);
        $this->assertSame((int) $sub->trial_ends_at->format('d'), $sub->billing_anchor_day);
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/subscriptions')
            && $r['nextDueDate'] === $sub->trial_ends_at->toDateString()
            && $r['billingType'] === 'PIX' && $r['value'] === 129.9);
        // Nenhuma cobrança avulsa/imediata.
        $this->assertSame(0, $this->enviadas('POST', '/payments.*'));
        $this->assertSame(SaasSubscriptionStatus::Trialing, $sub->status);
    }

    public function test_sem_documento_a_recorrencia_aguarda_dados_sem_retentar(): void
    {
        $sub = $this->assinatura($this->plano());
        $this->asaas([]);

        (new PrepareSaasRecurrence($this->tenant->id))->handle(app(SaasBillingManager::class));

        $this->assertSame('missing_billing_data', $sub->refresh()->remote_setup_error);
        $this->assertSame(0, count(Http::recorded()));

        $this->atuarComoDono();
        $this->getJson('/api/billing')->assertOk()
            ->assertJsonPath('subscription.recurrenceReady', false)
            ->assertJsonPath('subscription.setupIssue', 'missing_billing_data');
    }

    public function test_plano_gratis_nao_cria_cobranca_nem_aceita_forma_de_pagamento(): void
    {
        $this->asaas([]);
        $this->assinatura($this->plano('0.00'), ['status' => SaasSubscriptionStatus::Active, 'trial_ends_at' => null]);
        $this->perfilCompleto();
        $this->atuarComoDono();

        $this->postJson('/api/billing/payment-method', ['billingType' => 'PIX'])->assertStatus(422);
        (new PrepareSaasRecurrence($this->tenant->id))->handle(app(SaasBillingManager::class));

        $this->assertSame(0, count(Http::recorded()));
        $this->getJson('/api/billing')->assertOk()->assertJsonPath('plan.free', true)->assertJsonPath('subscription.setupIssue', null);
    }

    public function test_onboarding_com_boleto_e_documento_cria_recorrencia_em_boleto(): void
    {
        $plano = $this->plano();
        $this->asaas([
            'POST /customers' => ['id' => 'cus_onb'],
            'GET /subscriptions' => ['data' => []],
            'POST /subscriptions' => ['id' => 'sub_onb', 'status' => 'ACTIVE'],
        ]);

        $resultado = app(TenantProvisioningService::class)->provision([
            'id' => 'nova', 'nome' => 'Nova Barbearia', 'subdomain' => 'nova', 'saasPlanId' => $plano->id,
            'owner' => ['nome' => 'Dona Nova', 'email' => 'dona@nova.com', 'telefone' => '(31) 99999-7777', 'password' => 'senha-forte-1'],
            'billing' => ['type' => 'BOLETO', 'document' => '52998224725'],
        ]);

        $sub = $resultado->tenant->currentSaasSubscription();
        $this->assertSame('sub_onb', $sub->provider_subscription_id);
        $this->assertSame(SaasSubscriptionStatus::Trialing, $sub->status); // trial de fallback: sem cobrança agora
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/subscriptions')
            && $r['billingType'] === 'BOLETO' && $r['nextDueDate'] === $sub->trial_ends_at->toDateString());
        $perfil = SaasBillingProfile::where('tenant_id', 'nova')->first();
        $this->assertSame('Dona Nova', $perfil->billing_name);
        $this->assertSame('31999997777', $perfil->billing_phone);
    }

    public function test_timeout_na_criacao_remota_retenta_e_reaproveita_pelo_external_reference(): void
    {
        $sub = $this->assinatura($this->plano());
        $this->perfilCompleto();
        $criadas = 0;
        $this->asaas([
            'GET /subscriptions' => function () use (&$criadas, $sub) {
                // 2ª tentativa: o create anterior "deu timeout" mas foi criado no provider.
                return Http::response(['data' => $criadas > 0
                    ? [['id' => 'sub_criada', 'status' => 'ACTIVE', 'deleted' => false, 'externalReference' => $sub->id]]
                    : []], 200);
            },
            'POST /subscriptions' => function () use (&$criadas) {
                $criadas++;

                return Http::failedConnection();
            },
        ]);

        $job = new PrepareSaasRecurrence($this->tenant->id);
        try {
            $job->handle(app(SaasBillingManager::class));
            $this->fail('Deveria relançar para a fila retentar.');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('creation_failed', $e->getMessage());
        }
        $this->assertNull($sub->refresh()->provider_subscription_id);

        $job->handle(app(SaasBillingManager::class));

        $this->assertSame('sub_criada', $sub->refresh()->provider_subscription_id);
        $this->assertNull($sub->remote_setup_error);
        $this->assertSame(1, $criadas); // não criou uma segunda remota
    }

    /* ------------------------ forma de pagamento ------------------------ */

    public function test_cartao_novo_e_tokenizado_na_plataforma_e_vinculado_sem_guardar_pan(): void
    {
        $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1']);
        $this->perfilCompleto();
        $this->asaas([
            'POST /creditCard/tokenizeCreditCard' => ['creditCardToken' => 'tok_novo', 'creditCardBrand' => 'VISA', 'creditCardNumber' => '1111'],
            'POST /subscriptions/sub_1' => ['id' => 'sub_1'],
            'PUT /subscriptions/sub_1/creditCard' => ['id' => 'sub_1'],
        ]);
        $this->atuarComoDono();

        $resp = $this->postJson('/api/billing/payment-method', ['billingType' => 'CREDIT_CARD', 'consent' => true, 'card' => self::CARTAO])
            ->assertOk()
            ->assertJsonPath('paymentMethod.preferred', 'CREDIT_CARD')
            ->assertJsonPath('paymentMethod.card.brand', 'VISA')
            ->assertJsonPath('paymentMethod.card.last4', '1111');

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/creditCard/tokenizeCreditCard') && $r['customer'] === 'cus_1');
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/subscriptions/sub_1')
            && $r['billingType'] === 'CREDIT_CARD' && $r['updatePendingPayments'] === false);
        Http::assertSent(fn (Request $r) => $r->method() === 'PUT' && $r['creditCardToken'] === 'tok_novo');

        $perfil = SaasBillingProfile::where('tenant_id', $this->tenant->id)->first();
        $this->assertSame('tok_novo', $perfil->card_token);
        $this->assertNotNull($perfil->card_authorized_at);
        $bruto = (array) DB::table('saas_billing_profiles')->where('tenant_id', $this->tenant->id)->first();
        $this->assertNotSame('tok_novo', $bruto['card_token']); // cifrado
        foreach ([json_encode($bruto), $resp->getContent(), json_encode(DB::table('saas_billing_audit_logs')->get())] as $texto) {
            $this->assertStringNotContainsString('4111111111111111', (string) $texto);
            $this->assertStringNotContainsString('4111 1111 1111 1111', (string) $texto);
            $this->assertStringNotContainsString('tok_novo', (string) $texto);
        }
    }

    public function test_cartao_exige_consentimento_e_dados_completos(): void
    {
        $this->asaas([]);
        $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1']);
        $this->atuarComoDono();

        $this->postJson('/api/billing/payment-method', ['billingType' => 'CREDIT_CARD', 'consent' => false, 'card' => self::CARTAO])
            ->assertStatus(422);
        $this->postJson('/api/billing/payment-method', ['billingType' => 'CREDIT_CARD', 'consent' => true, 'card' => self::CARTAO])
            ->assertStatus(422)->assertJsonPath('code', 'missing_billing_data');

        $this->assertSame(0, count(Http::recorded()));
    }

    public function test_cartao_recusado_na_validacao_nao_altera_preferencia(): void
    {
        $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1']);
        $this->perfilCompleto();
        $this->asaas([
            'POST /creditCard/tokenizeCreditCard' => fn () => Http::response(['errors' => [['code' => 'invalid_creditCard', 'description' => 'Cartão inválido']]], 400),
        ]);
        $this->atuarComoDono();

        $this->postJson('/api/billing/payment-method', ['billingType' => 'CREDIT_CARD', 'consent' => true, 'card' => self::CARTAO])
            ->assertStatus(422)->assertJsonMissing(['description' => 'Cartão inválido']);

        $perfil = SaasBillingProfile::where('tenant_id', $this->tenant->id)->first();
        $this->assertSame(SaasBillingType::Pix, $perfil->billing_type);
        $this->assertNull($perfil->card_token);
        $this->assertSame(0, $this->enviadas('POST', '/subscriptions/.*'));
    }

    public function test_troca_de_cartao_substitui_o_salvo_sem_trocar_a_forma(): void
    {
        $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::Active]);
        $this->perfilCompleto(['billing_type' => SaasBillingType::CreditCard, 'card_token' => 'tok_velho', 'card_brand' => 'MASTERCARD', 'card_last4' => '5454']);
        $this->asaas([
            'POST /creditCard/tokenizeCreditCard' => ['creditCardToken' => 'tok_novo', 'creditCardBrand' => 'VISA', 'creditCardNumber' => '1111'],
            'PUT /subscriptions/sub_1/creditCard' => ['id' => 'sub_1'],
        ]);
        $this->atuarComoDono();

        $this->postJson('/api/billing/payment-method', ['billingType' => 'CREDIT_CARD', 'consent' => true, 'card' => self::CARTAO])
            ->assertOk()->assertJsonPath('paymentMethod.card.last4', '1111');

        $this->assertSame(0, $this->enviadas('POST', '/subscriptions/sub_1')); // forma não mudou
        $this->assertSame('tok_novo', SaasBillingProfile::where('tenant_id', $this->tenant->id)->first()->card_token);
    }

    public function test_falha_ao_vincular_cartao_compensa_a_forma_remota(): void
    {
        $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1']);
        $this->perfilCompleto();
        $formas = [];
        $this->asaas([
            'POST /creditCard/tokenizeCreditCard' => ['creditCardToken' => 'tok_novo', 'creditCardBrand' => 'VISA', 'creditCardNumber' => '1111'],
            'POST /subscriptions/sub_1' => function (Request $r) use (&$formas) {
                $formas[] = $r['billingType'];

                return Http::response(['id' => 'sub_1'], 200);
            },
            'PUT /subscriptions/sub_1/creditCard' => fn () => Http::response(['errors' => [['code' => 'invalid_action']]], 400),
        ]);
        $this->atuarComoDono();

        $this->postJson('/api/billing/payment-method', ['billingType' => 'CREDIT_CARD', 'consent' => true, 'card' => self::CARTAO])
            ->assertStatus(422);

        $this->assertSame(['CREDIT_CARD', 'PIX'], $formas); // voltou para a anterior
        $perfil = SaasBillingProfile::where('tenant_id', $this->tenant->id)->first();
        $this->assertSame(SaasBillingType::Pix, $perfil->billing_type);
        $this->assertNull($perfil->card_token);
    }

    public function test_cartao_salvo_nao_sobrepoe_preferencia_pix_na_recorrencia(): void
    {
        $sub = $this->assinatura($this->plano());
        $this->perfilCompleto(['billing_type' => SaasBillingType::Pix, 'card_token' => 'tok_salvo', 'card_last4' => '1111']);
        $this->asaas([
            'GET /subscriptions' => ['data' => []],
            'POST /subscriptions' => ['id' => 'sub_pix', 'status' => 'ACTIVE'],
        ]);

        (new PrepareSaasRecurrence($this->tenant->id))->handle(app(SaasBillingManager::class));

        $this->assertSame('sub_pix', $sub->refresh()->provider_subscription_id);
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/subscriptions')
            && $r['billingType'] === 'PIX' && ! isset($r['creditCardToken']));
    }

    public function test_trocar_para_boleto_vale_para_as_proximas_e_nao_cria_divida(): void
    {
        $sub = $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::Active]);
        $this->fatura($sub, 'pay_aberta');
        $this->perfilCompleto();
        $this->asaas(['POST /subscriptions/sub_1' => ['id' => 'sub_1']]);
        $this->atuarComoDono();

        $this->postJson('/api/billing/payment-method', ['billingType' => 'BOLETO'])
            ->assertOk()->assertJsonPath('paymentMethod.preferred', 'BOLETO')
            ->assertJsonFragment(['message' => 'Pronto! As próximas mensalidades serão emitidas por boleto. Faturas já emitidas mantêm a forma original — você pode pagá-las pelas instruções de cada uma.']);

        $this->assertSame(1, SaasInvoice::count()); // nenhuma fatura nova
        $this->assertSame('PIX', SaasInvoice::first()->billing_type); // emitida mantém a forma
        $this->assertSame(0, $this->enviadas('POST', '/payments.*'));
    }

    public function test_alteracao_concorrente_da_forma_de_pagamento_e_bloqueada(): void
    {
        $this->asaas([]);
        $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1']);
        $this->perfilCompleto();
        $this->atuarComoDono();
        $lock = Cache::lock('saas-payment-method:'.$this->tenant->id, 90);
        $lock->get();

        $this->postJson('/api/billing/payment-method', ['billingType' => 'BOLETO'])->assertStatus(409);

        $lock->release();
        $this->assertSame(0, count(Http::recorded()));
    }

    /* ------------------------ pagar com cartão ------------------------ */

    public function test_pagar_fatura_vencida_com_cartao_salvo_regulariza_sem_relogin(): void
    {
        $sub = $this->assinatura($this->plano(), [
            'provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::Suspended, 'suspension_reason' => 'financial',
        ]);
        $fatura = $this->fatura($sub, 'pay_1', ['status' => 'expired', 'due_at' => now()->subDays(10)->startOfDay()]);
        $this->perfilCompleto(['billing_type' => SaasBillingType::CreditCard, 'card_token' => 'tok_1', 'card_last4' => '1111']);
        $this->asaas([
            'POST /payments/pay_1/payWithCreditCard' => ['id' => 'pay_1', 'status' => 'CONFIRMED', 'billingType' => 'CREDIT_CARD', 'confirmedDate' => now()->toDateString()],
        ]);
        $this->atuarComoDono();

        $this->getJson('/api/barbeiros')->assertStatus(403)->assertJsonPath('code', 'subscription_inactive');

        $this->postJson("/api/billing/invoices/{$fatura->id}/pay-with-card")
            ->assertOk()->assertJsonPath('state', 'paid')->assertJsonPath('invoice.paidMethod', 'CREDIT_CARD');

        $this->assertSame(SaasSubscriptionStatus::Active, $sub->refresh()->status);
        $this->getJson('/api/billing/status')->assertOk()->assertJsonPath('access', true);
        $this->getJson('/api/barbeiros')->assertOk(); // mesmo token: sem novo login
    }

    public function test_timeout_no_cartao_fica_em_verificacao_e_nao_cobra_duas_vezes(): void
    {
        $sub = $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::PastDue]);
        $fatura = $this->fatura($sub, 'pay_1', ['status' => 'expired']);
        $this->perfilCompleto(['card_token' => 'tok_1', 'card_last4' => '1111']);
        $cobrancas = 0;
        $this->asaas([
            'POST /payments/pay_1/payWithCreditCard' => function () use (&$cobrancas) {
                $cobrancas++;

                return Http::failedConnection();
            },
            'GET /payments/pay_1' => ['id' => 'pay_1', 'status' => 'RECEIVED', 'billingType' => 'CREDIT_CARD', 'paymentDate' => now()->toDateString()],
        ]);
        $this->atuarComoDono();

        $this->postJson("/api/billing/invoices/{$fatura->id}/pay-with-card")->assertOk()->assertJsonPath('state', 'verifying');
        $this->assertSame('verifying', $fatura->refresh()->card_charge_state);
        $this->assertSame(SaasInvoiceStatus::Expired, $fatura->status); // incerteza não libera

        // Novo clique: consulta antes; o provider confirma → não cobra de novo.
        $this->postJson("/api/billing/invoices/{$fatura->id}/pay-with-card")->assertOk()->assertJsonPath('state', 'paid');
        $this->assertSame(1, $cobrancas);
        $this->assertSame(SaasSubscriptionStatus::Active, $sub->refresh()->status);
    }

    public function test_cartao_recusado_mantem_restricao(): void
    {
        $sub = $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::Suspended, 'suspension_reason' => 'financial']);
        $fatura = $this->fatura($sub, 'pay_1', ['status' => 'expired']);
        $this->perfilCompleto(['card_token' => 'tok_1', 'card_last4' => '1111']);
        $this->asaas([
            'POST /payments/pay_1/payWithCreditCard' => fn () => Http::response(['errors' => [['code' => 'invalid_creditCard', 'description' => 'Transação não autorizada']]], 400),
        ]);
        $this->atuarComoDono();

        $this->postJson("/api/billing/invoices/{$fatura->id}/pay-with-card")
            ->assertOk()->assertJsonPath('state', 'failed')->assertJsonPath('invoice.cardCharge', 'failed');

        $this->assertSame(SaasSubscriptionStatus::Suspended, $sub->refresh()->status);
        $this->assertSame(SaasInvoiceStatus::Expired, $fatura->refresh()->status);
    }

    public function test_clique_duplo_no_pagamento_e_bloqueado(): void
    {
        $this->asaas([]);
        $sub = $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1']);
        $fatura = $this->fatura($sub, 'pay_1');
        $this->perfilCompleto(['card_token' => 'tok_1']);
        $this->atuarComoDono();
        $lock = Cache::lock('saas-invoice-pay:'.$fatura->id, 90);
        $lock->get();

        $this->postJson("/api/billing/invoices/{$fatura->id}/pay-with-card")->assertStatus(409);

        $lock->release();
        $this->assertSame(0, count(Http::recorded()));
    }

    /* ---------------------- histórico e instruções ---------------------- */

    public function test_historico_inclui_contratos_anteriores_com_forma_prevista_e_usada(): void
    {
        // No SQLite dos testes, a reconstrução de tabela da migration de FKs perde
        // o WHERE do índice parcial "uma vigente por tenant" (no PostgreSQL ele
        // segue parcial). Recria como em produção para ter contratos anteriores.
        DB::statement('DROP INDEX IF EXISTS saas_subscriptions_uma_vigente');
        DB::statement("CREATE UNIQUE INDEX saas_subscriptions_uma_vigente ON saas_subscriptions (tenant_id) WHERE status IN ('trialing', 'active', 'past_due', 'incomplete')");

        $antigo = $this->assinatura($this->plano('99.90'), ['status' => SaasSubscriptionStatus::Canceled, 'ended_at' => now()->subMonth(), 'created_at' => now()->subYear()]);
        $this->fatura($antigo, 'pay_antiga', ['status' => 'paid', 'billing_type' => 'BOLETO', 'paid_billing_type' => 'PIX', 'due_at' => now()->subMonths(3), 'paid_at' => now()->subMonths(3)]);
        $atual = $this->assinatura($this->plano(), ['status' => SaasSubscriptionStatus::Active]);
        $this->fatura($atual, 'pay_atual', ['billing_type' => 'CREDIT_CARD']);
        $this->atuarComoDono();

        $resp = $this->getJson('/api/billing/invoices')->assertOk()->assertJsonPath('meta.total', 2);
        $porId = collect($resp->json('data'))->keyBy(fn ($i) => $i['expectedMethod']);

        $this->assertTrue($porId['CREDIT_CARD']['currentContract']);
        $this->assertFalse($porId['BOLETO']['currentContract']);
        $this->assertSame('PIX', $porId['BOLETO']['paidMethod']); // efetiva ≠ prevista
        $this->assertNull($porId['CREDIT_CARD']['paidMethod']);
    }

    public function test_instrucoes_pix_e_boleto_da_fatura_e_isolamento_entre_tenants(): void
    {
        $sub = $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1']);
        $fatura = $this->fatura($sub, 'pay_1', ['billing_type' => null, 'bank_slip_url' => 'https://sandbox.asaas.com/b/pdf/x']);
        $this->asaas([
            'GET /payments/pay_1' => ['id' => 'pay_1', 'status' => 'PENDING', 'billingType' => 'UNDEFINED', 'invoiceUrl' => 'https://sandbox.asaas.com/i/x'],
            'GET /payments/pay_1/pixQrCode' => ['encodedImage' => 'iVBOR', 'payload' => '00020126PIXCOPIA', 'expirationDate' => '2031-01-01 23:59:59'],
            'GET /payments/pay_1/identificationField' => ['identificationField' => '34191.79001 01043.510047', 'barCode' => '3419'],
        ]);
        $this->atuarComoDono();

        $this->getJson("/api/billing/invoices/{$fatura->id}")->assertOk()
            ->assertJsonPath('instructions.pix.copyPaste', '00020126PIXCOPIA')
            ->assertJsonPath('instructions.boleto.digitableLine', '34191.79001 01043.510047')
            ->assertJsonPath('invoiceUrl', 'https://sandbox.asaas.com/i/x');

        // Fatura de OUTRA barbearia: 404 (nunca vaza).
        $outro = $this->criarTenant('outra', 'outra');
        $subOutro = $this->assinatura($this->plano(), [], $outro);
        $faturaOutro = $this->fatura($subOutro, 'pay_outro');
        $this->getJson("/api/billing/invoices/{$faturaOutro->id}")->assertNotFound();
        $this->postJson("/api/billing/invoices/{$faturaOutro->id}/pay-with-card")->assertNotFound();
    }

    /* ------------------- confirmação, ordem e restrição ------------------- */

    public function test_webhook_fora_de_ordem_e_duplicado_nao_desfaz_pagamento(): void
    {
        $sub = $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::PastDue]);
        $fatura = $this->fatura($sub, 'pay_1');
        $pagamento = ['id' => 'pay_1', 'subscription' => 'sub_1', 'value' => 129.90, 'billingType' => 'BOLETO', 'paymentDate' => now()->subDay()->toDateString()];

        $this->webhook(['id' => 'evt_1', 'event' => 'PAYMENT_RECEIVED', 'payment' => $pagamento + ['status' => 'RECEIVED']])->assertOk();
        $this->webhook(['id' => 'evt_1', 'event' => 'PAYMENT_RECEIVED', 'payment' => $pagamento + ['status' => 'RECEIVED']])->assertOk();
        $this->webhook(['id' => 'evt_0', 'event' => 'PAYMENT_OVERDUE', 'payment' => $pagamento + ['status' => 'OVERDUE']])->assertOk();

        $fatura->refresh();
        $this->assertSame(SaasInvoiceStatus::Paid, $fatura->status);
        $this->assertSame('BOLETO', $fatura->paid_billing_type);
        $this->assertSame(now()->subDay()->toDateString(), $fatura->paid_at->toDateString());
        $this->assertSame(SaasSubscriptionStatus::Active, $sub->refresh()->status);
        $this->assertDatabaseHas('saas_billing_audit_logs', ['event' => 'invoice_transition_ignored']);
        $this->assertSame(1, DB::table('saas_billing_audit_logs')->where('event', 'invoice_paid')->count());
    }

    public function test_criar_cobranca_ou_assinatura_ativa_nao_libera_acesso(): void
    {
        $sub = $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::Suspended, 'suspension_reason' => 'financial']);

        $this->webhook(['id' => 'evt_c', 'event' => 'PAYMENT_CREATED', 'payment' => ['id' => 'pay_novo', 'subscription' => 'sub_1', 'value' => 129.90, 'status' => 'PENDING', 'dueDate' => now()->addDays(3)->toDateString(), 'billingType' => 'PIX']])->assertOk();

        $this->assertSame(SaasSubscriptionStatus::Suspended, $sub->refresh()->status);
        $this->assertSame('PIX', SaasInvoice::where('provider_payment_id', 'pay_novo')->value('billing_type'));
    }

    public function test_pagar_fatura_antiga_nao_libera_com_outra_vencida(): void
    {
        $sub = $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::Suspended, 'suspension_reason' => 'financial']);
        $antiga = $this->fatura($sub, 'pay_jan', ['status' => 'expired', 'due_at' => now()->subMonths(2)->startOfDay()]);
        $recente = $this->fatura($sub, 'pay_fev', ['status' => 'expired', 'due_at' => now()->subMonth()->startOfDay()]);
        $sync = app(SaasSubscriptionSynchronizer::class);

        $sync->syncInvoice($antiga->id, SaasInvoiceStatus::Paid);
        $this->assertSame(SaasSubscriptionStatus::Suspended, $sub->refresh()->status);
        $this->assertDatabaseHas('saas_billing_audit_logs', ['event' => 'payment_partial_still_blocked']);

        $sync->syncInvoice($recente->id, SaasInvoiceStatus::Paid);
        $this->assertSame(SaasSubscriptionStatus::Active, $sub->refresh()->status);
        $this->assertNull($sub->suspension_reason);
    }

    public function test_pagamento_nao_remove_suspensao_administrativa(): void
    {
        $sub = $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::Suspended, 'suspension_reason' => 'administrative']);
        $fatura = $this->fatura($sub, 'pay_1', ['status' => 'expired']);
        $this->atuarComoDono();

        app(SaasSubscriptionSynchronizer::class)->syncInvoice($fatura->id, SaasInvoiceStatus::Paid);

        $this->assertSame(SaasSubscriptionStatus::Suspended, $sub->refresh()->status);
        $this->assertDatabaseHas('saas_billing_audit_logs', ['event' => 'payment_kept_admin_suspension']);
        $this->getJson('/api/billing/status')->assertOk()->assertJsonPath('access', false)->assertJsonPath('reason', 'suspended_admin');
    }

    public function test_reconciliacao_recupera_pagamento_de_fatura_vencida(): void
    {
        $sub = $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::PastDue, 'grace_period_ends_at' => now()->subDay()]);
        $fatura = $this->fatura($sub, 'pay_1', ['status' => 'expired', 'due_at' => now()->subDays(9)->startOfDay()]);
        $this->asaas(['GET /payments/pay_1' => ['id' => 'pay_1', 'status' => 'RECEIVED', 'billingType' => 'PIX', 'paymentDate' => now()->toDateString()]]);

        app()->call([new ReconcileSaasInvoice($fatura->id), 'handle']);

        $this->assertSame(SaasInvoiceStatus::Paid, $fatura->refresh()->status);
        $this->assertSame('PIX', $fatura->paid_billing_type);
        $this->assertSame(SaasSubscriptionStatus::Active, $sub->refresh()->status);
    }

    public function test_acesso_restrito_dono_equipe_e_permissoes(): void
    {
        $this->assinatura($this->plano(), ['status' => SaasSubscriptionStatus::PastDue, 'grace_period_ends_at' => now()->subDay()]);

        // Equipe sem permissão: vê só a situação (aviso seguro), não as faturas.
        $this->atuarComo('barbeiro');
        $this->getJson('/api/billing/status')->assertOk()
            ->assertJsonPath('access', false)->assertJsonPath('reason', 'past_due')->assertJsonPath('canManage', false);
        $this->getJson('/api/billing/invoices')->assertStatus(403)->assertJsonMissing(['code' => 'subscription_inactive']);
        $this->getJson('/api/dashboard')->assertStatus(403)->assertJsonPath('code', 'subscription_inactive');

        // Dono: regulariza pelo billing; o resto do painel fica bloqueado no backend.
        $this->atuarComoDono();
        $this->getJson('/api/billing/status')->assertOk()->assertJsonPath('canManage', true);
        $this->getJson('/api/billing/invoices')->assertOk();
        $this->getJson('/api/auth/me')->assertOk();
        $this->getJson('/api/barbeiros')->assertStatus(403)->assertJsonPath('code', 'subscription_inactive');
        $this->patchJson('/api/barbearia', ['nome' => 'X'])->assertStatus(403)->assertJsonPath('code', 'subscription_inactive');
    }

    public function test_api_de_billing_nao_expoe_token_nem_documento(): void
    {
        $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::Active]);
        $this->perfilCompleto(['billing_type' => SaasBillingType::CreditCard, 'card_token' => 'tok_secreto', 'card_brand' => 'VISA', 'card_last4' => '1111', 'card_authorized_ip' => '10.0.0.9']);
        $this->atuarComoDono();

        $json = $this->getJson('/api/billing')->assertOk()
            ->assertJsonPath('paymentMethod.card.last4', '1111')
            ->getContent();

        foreach (['tok_secreto', '52998224725', '10.0.0.9', 'cus_1', 'sub_1'] as $sensivel) {
            $this->assertStringNotContainsString($sensivel, $json);
        }
    }

    /* ------------------------- aniversário do ciclo ------------------------- */

    public function test_ancora_31_nao_desloca_em_meses_curtos_nem_com_pagamento_atrasado(): void
    {
        Carbon::setTestNow('2027-03-05 10:00:00'); // pagamentos atrasados
        $sub = $this->assinatura($this->plano(), ['provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::Active, 'billing_anchor_day' => 31, 'current_period_end' => '2027-01-31']);
        $jan = $this->fatura($sub, 'pay_jan', ['due_at' => '2027-01-31']);
        $fev = $this->fatura($sub, 'pay_fev', ['due_at' => '2027-02-28']);
        $sync = app(SaasSubscriptionSynchronizer::class);

        $sync->syncInvoice($jan->id, SaasInvoiceStatus::Paid);
        $this->assertSame('2027-02-28', $sub->refresh()->current_period_end->toDateString());
        $this->assertSame('2027-01-31', $jan->refresh()->period_start->toDateString());

        $sync->syncInvoice($fev->id, SaasInvoiceStatus::Paid);
        $this->assertSame('2027-03-31', $sub->refresh()->current_period_end->toDateString()); // volta ao dia 31
        Carbon::setTestNow();
    }

    public function test_aniversarios_29_30_e_anual_em_ano_bissexto(): void
    {
        $m = BillingInterval::Monthly;
        $this->assertSame('2027-02-28', $m->nextAnchored(Carbon::parse('2027-01-29'), 29)->toDateString());
        $this->assertSame('2027-03-29', $m->nextAnchored(Carbon::parse('2027-02-28'), 29)->toDateString());
        $this->assertSame('2028-02-29', $m->nextAnchored(Carbon::parse('2028-01-30'), 30)->toDateString());
        $this->assertSame('2028-03-30', $m->nextAnchored(Carbon::parse('2028-02-29'), 30)->toDateString());
        $this->assertSame('2027-04-30', $m->nextAnchored(Carbon::parse('2027-03-31'), 31)->toDateString());
        $this->assertSame('2029-02-28', BillingInterval::Yearly->nextAnchored(Carbon::parse('2028-02-29'), 29)->toDateString());
    }
}
