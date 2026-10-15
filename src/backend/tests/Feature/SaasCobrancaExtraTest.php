<?php

namespace Tests\Feature;

use App\Enums\SaasInvoiceStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Enums\UserType;
use App\Jobs\EnviarCobrancaExtra;
use App\Jobs\ReconcileSaasSubscriptionInvoices;
use App\Models\SaasBillingAuditLog;
use App\Models\SaasBillingProfile;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Cobrança extra avulsa da AW Code: emitida no Asaas sem duplicar (referência
 * própria), paga pelo dono em Faturas, sem renovar período nem bloquear o
 * acesso quando vence. Valor/vencimento ajustados no Asaas chegam à fatura.
 */
class SaasCobrancaExtraTest extends TestCase
{
    use RefreshDatabase;

    private SaasSubscription $sub;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('saas_billing.provider', 'asaas');
        config()->set('saas_billing.asaas.environment', 'sandbox');
        config()->set('saas_billing.asaas.api_key', 'PLAT_KEY');
        config()->set('saas_billing.asaas.webhook_token', 'SAASWH');
        $this->tenant->update(['cnpj' => '11222333000181']);
        Http::preventStrayRequests();
        SaasBillingProfile::create(['tenant_id' => $this->tenant->id, 'provider' => 'asaas', 'provider_customer_id' => 'cus_1']);

        $plano = SaasPlan::create([
            'nome' => 'Pro', 'slug' => 'pro-'.uniqid(), 'preco' => '199.90', 'billing_interval' => 'monthly',
            'trial_days' => 0, 'allow_custom_whatsapp' => false, 'allow_online_payments' => true, 'features' => [], 'ativo' => true,
        ]);
        $this->sub = SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $plano->id, 'provider' => 'asaas',
            'provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::Active,
            'current_period_end' => now()->addDays(20), 'billing_anchor_day' => 5,
        ]);
    }

    private function admin(): void
    {
        $admin = new User;
        $admin->forceFill([
            'name' => 'Admin', 'email' => 'admin@plataforma.com', 'password' => 'senha1234',
            'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $admin->saveQuietly();
        app(CurrentTenant::class)->forget();
        Sanctum::actingAs($admin);
    }

    private function emitir(array $o = []): TestResponse
    {
        return $this->postJson("/api/platform/tenants/{$this->tenant->id}/extra-invoices", array_merge([
            'valor' => 450, 'descricao' => 'Consultoria de implantação', 'vencimento' => now()->addDays(5)->toDateString(),
        ], $o));
    }

    private function webhook(string $id, string $evento, array $payment): void
    {
        $this->postJson('/api/webhooks/saas-billing/asaas', ['id' => $id, 'event' => $evento, 'payment' => $payment],
            ['asaas-access-token' => 'SAASWH'])->assertOk();
    }

    public function test_extra_e_emitida_uma_vez_com_referencia_propria(): void
    {
        Http::fake([
            '*/payments?*' => Http::response(['data' => []], 200),
            '*/payments' => Http::response(['id' => 'pay_extra', 'status' => 'PENDING', 'billingType' => 'UNDEFINED', 'invoiceUrl' => 'https://asaas/i/1'], 200),
            '*' => Http::response(['data' => []], 200),
        ]);
        $this->admin();

        $id = $this->emitir()->assertCreated()->assertJsonPath('emitida', true)->json('id');

        $fatura = SaasInvoice::find($id);
        $this->assertSame('extra', $fatura->purpose);
        $this->assertNull($fatura->saas_subscription_id);
        $this->assertSame('pay_extra', $fatura->provider_payment_id);
        $this->assertSame('450.00', $fatura->amount);
        Http::assertSent(fn ($r) => $r->method() === 'POST' && str_ends_with($r->url(), '/payments')
            && data_get($r->data(), 'externalReference') === "extra:{$id}" && data_get($r->data(), 'billingType') === 'UNDEFINED');
    }

    public function test_envio_incerto_e_resolvido_pela_referencia_sem_duplicar(): void
    {
        Http::fake([
            // Só o reenvio procura (na emissão a fatura acabou de nascer): achou.
            '*/payments?*' => Http::response(['data' => [['id' => 'pay_extra', 'status' => 'PENDING']]], 200),
            '*/payments' => Http::response(['errors' => [['code' => '503']]], 503), // sem resposta útil
            '*' => Http::response(['data' => []], 200),
        ]);
        $this->admin();

        $id = $this->emitir()->assertCreated()->assertJsonPath('emitida', false)->json('id');
        $this->assertSame(SaasInvoiceStatus::Pending, SaasInvoice::find($id)->status);

        // Reconciliação: acha pela referência e não cria outra.
        $this->travel(3)->minutes();
        Artisan::call('saas:reconcile-invoices');

        $this->assertSame('pay_extra', SaasInvoice::find($id)->provider_payment_id);
        $this->assertSame(1, collect(Http::recorded())->filter(fn ($p) => $p[0]->method() === 'POST' && str_ends_with($p[0]->url(), '/payments'))->count());
    }

    public function test_recusa_do_asaas_nao_deixa_fatura_em_aberto(): void
    {
        Http::fake([
            '*/payments?*' => Http::response(['data' => []], 200),
            '*/payments' => Http::response(['errors' => [['code' => 'invalid_value', 'description' => 'x']]], 400),
            '*' => Http::response(['data' => []], 200),
        ]);
        $this->admin();

        $this->emitir()->assertUnprocessable()->assertJsonPath('code', 'provider_refused');
        $this->assertSame(SaasInvoiceStatus::Cancelled, SaasInvoice::where('purpose', 'extra')->first()->status);
    }

    public function test_sem_cpf_cnpj_nao_emite(): void
    {
        $this->tenant->update(['cnpj' => null]);
        $this->admin();

        $this->emitir()->assertUnprocessable()->assertJsonPath('code', 'missing_billing_data');
        $this->assertSame(0, SaasInvoice::where('purpose', 'extra')->count());
    }

    private function extraEmitida(string $status = 'pending', string $id = 'pay_extra'): SaasInvoice
    {
        return SaasInvoice::create([
            'tenant_id' => $this->tenant->id, 'saas_subscription_id' => null, 'purpose' => 'extra',
            'description' => 'Consultoria', 'provider' => 'asaas', 'provider_payment_id' => $id,
            'amount' => '450.00', 'status' => $status, 'due_at' => now()->addDays(5),
        ]);
    }

    public function test_extra_paga_nao_renova_o_periodo(): void
    {
        $this->extraEmitida();
        $fim = $this->sub->current_period_end->toDateString();

        $this->webhook('evt_p', 'PAYMENT_RECEIVED', ['id' => 'pay_extra', 'status' => 'RECEIVED', 'billingType' => 'PIX', 'value' => 450]);

        $this->assertSame(SaasInvoiceStatus::Paid, SaasInvoice::where('provider_payment_id', 'pay_extra')->first()->status);
        $this->assertSame($fim, $this->sub->fresh()->current_period_end->toDateString());
    }

    public function test_extra_vencida_nao_bloqueia_o_acesso_nem_a_troca_de_plano(): void
    {
        $this->extraEmitida();

        $this->webhook('evt_v', 'PAYMENT_OVERDUE', ['id' => 'pay_extra', 'status' => 'OVERDUE']);

        $this->assertSame(SaasInvoiceStatus::Expired, SaasInvoice::where('provider_payment_id', 'pay_extra')->first()->status);
        $this->assertSame(SaasSubscriptionStatus::Active, $this->sub->fresh()->status);
        $this->atuarComoDono();
        $this->getJson('/api/barbeiros')->assertOk();
        $this->getJson('/api/billing/plans')->assertOk()->assertJsonPath('blocked', null);
    }

    public function test_webhook_que_chega_antes_do_id_completa_o_vinculo(): void
    {
        $fatura = $this->extraEmitida('pending', 'tmp');
        $fatura->update(['provider_payment_id' => null]);

        $this->webhook('evt_c', 'PAYMENT_CONFIRMED', [
            'id' => 'pay_cedo', 'status' => 'CONFIRMED', 'billingType' => 'CREDIT_CARD', 'externalReference' => "extra:{$fatura->id}",
        ]);

        $fatura->refresh();
        $this->assertSame('pay_cedo', $fatura->provider_payment_id);
        $this->assertSame(SaasInvoiceStatus::Paid, $fatura->status);
    }

    public function test_dono_ve_a_extra_em_faturas(): void
    {
        $this->extraEmitida();
        $this->atuarComoDono();

        $faturas = collect($this->getJson('/api/billing')->assertOk()->json('invoices'));

        $extra = $faturas->firstWhere('purpose', 'extra');
        $this->assertNotNull($extra);
        $this->assertSame('Consultoria', $extra['description']);
    }

    public function test_cancelar_extra_remove_no_asaas_e_marca_cancelada(): void
    {
        Http::fake(['*/payments/pay_extra' => Http::response(['deleted' => true], 200)]);
        $fatura = $this->extraEmitida();
        $this->admin();

        $this->postJson("/api/platform/saas-invoices/{$fatura->id}/cancel-extra")->assertOk()->assertJsonPath('status', 'cancelled');
        Http::assertSent(fn ($r) => $r->method() === 'DELETE' && str_ends_with($r->url(), '/payments/pay_extra'));
    }

    public function test_ajuste_de_valor_e_vencimento_no_asaas_chega_a_fatura_em_aberto(): void
    {
        $mensal = SaasInvoice::create([
            'tenant_id' => $this->tenant->id, 'saas_subscription_id' => $this->sub->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_m', 'amount' => '199.90', 'status' => 'pending', 'due_at' => now()->addDays(5),
        ]);
        $novo = now()->addDays(12)->toDateString();

        $this->webhook('evt_u', 'PAYMENT_UPDATED', ['id' => 'pay_m', 'status' => 'PENDING', 'subscription' => 'sub_1', 'value' => 149.9, 'dueDate' => $novo]);

        $mensal->refresh();
        $this->assertSame('149.90', $mensal->amount);
        $this->assertSame($novo, $mensal->due_at->toDateString());
        $this->assertDatabaseHas('saas_invoice_events', ['saas_invoice_id' => $mensal->id, 'type' => 'amount_adjusted']);
    }

    public function test_ajuste_nao_mexe_em_fatura_paga(): void
    {
        $paga = SaasInvoice::create([
            'tenant_id' => $this->tenant->id, 'saas_subscription_id' => $this->sub->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_p', 'amount' => '199.90', 'status' => 'paid', 'due_at' => now()->subDays(5), 'paid_at' => now()->subDays(5),
        ]);

        $this->webhook('evt_u2', 'PAYMENT_UPDATED', ['id' => 'pay_p', 'status' => 'PENDING', 'subscription' => 'sub_1', 'value' => 1]);

        $this->assertSame('199.90', $paga->fresh()->amount);
    }

    public function test_reconciliacao_so_dispara_envio_de_extra_sem_id(): void
    {
        Bus::fake([EnviarCobrancaExtra::class]);
        $fatura = $this->extraEmitida();
        $fatura->update(['provider_payment_id' => null]);
        $this->travel(3)->minutes();

        Artisan::call('saas:reconcile-invoices');

        Bus::assertDispatched(EnviarCobrancaExtra::class, fn ($j) => $j->invoiceId === $fatura->id);
    }

    private function posts(string $sufixo): int
    {
        return collect(Http::recorded())->filter(fn ($p) => $p[0]->method() === 'POST' && str_ends_with($p[0]->url(), $sufixo))->count();
    }

    private function extraSemId(array $o = []): SaasInvoice
    {
        return SaasInvoice::create(array_merge([
            'tenant_id' => $this->tenant->id, 'saas_subscription_id' => null, 'purpose' => 'extra',
            'description' => 'Consultoria', 'provider' => 'asaas', 'provider_payment_id' => null,
            'amount' => '450.00', 'status' => 'pending', 'due_at' => now()->addDays(5),
        ], $o));
    }

    public function test_reenvio_com_busca_sem_resposta_nao_cria_outra_cobranca(): void
    {
        Http::fake([
            '*/payments?*' => Http::response(['errors' => [['code' => '503']]], 503),
            '*/payments' => Http::response(['errors' => [['code' => '503']]], 503),
            '*' => Http::response(['data' => []], 200),
        ]);
        $this->admin();

        $id = $this->emitir()->assertCreated()->assertJsonPath('emitida', false)->json('id');
        $this->travel(3)->minutes();
        Artisan::call('saas:reconcile-invoices');

        // Só a tentativa da emissão: com a busca falhando, ninguém cria outra.
        $this->assertSame(1, $this->posts('/payments'));
        $fatura = SaasInvoice::find($id);
        $this->assertSame(SaasInvoiceStatus::Pending, $fatura->status);
        $this->assertNull($fatura->provider_payment_id);
        $this->assertDatabaseHas('saas_billing_audit_logs', ['event' => 'extra_invoice_lookup_failed']);
    }

    public function test_cancelar_extra_incerta_procura_pela_referencia_e_apaga_no_asaas(): void
    {
        Http::fake([
            '*/payments?*' => Http::response(['data' => [['id' => 'pay_a', 'status' => 'PENDING']]], 200),
            '*/payments/pay_a' => Http::response(['deleted' => true], 200),
        ]);
        $fatura = $this->extraSemId();
        $this->admin();

        $this->postJson("/api/platform/saas-invoices/{$fatura->id}/cancel-extra")->assertOk()->assertJsonPath('status', 'cancelled');

        Http::assertSent(fn ($r) => $r->method() === 'GET' && str_contains($r->url(), 'externalReference=extra%3A'.$fatura->id));
        Http::assertSent(fn ($r) => $r->method() === 'DELETE' && str_ends_with($r->url(), '/payments/pay_a'));
        $this->assertSame('pay_a', $fatura->fresh()->provider_payment_id);
    }

    public function test_cancelar_extra_incerta_com_busca_sem_resposta_e_recusado(): void
    {
        Http::fake(['*/payments?*' => Http::response(['errors' => [['code' => '502']]], 502)]);
        $fatura = $this->extraSemId();
        $this->admin();

        $this->postJson("/api/platform/saas-invoices/{$fatura->id}/cancel-extra")->assertStatus(503)->assertJsonPath('code', 'provider_unavailable');

        $this->assertSame(SaasInvoiceStatus::Pending, $fatura->fresh()->status);
        Http::assertNotSent(fn ($r) => $r->method() === 'DELETE');
    }

    public function test_cancelar_nao_cruza_com_envio_em_andamento(): void
    {
        $fatura = $this->extraSemId();
        Cache::lock('saas-extra:'.$fatura->id, 90)->get(); // EnviarCobrancaExtra no meio do createPayment
        $this->admin();

        $this->postJson("/api/platform/saas-invoices/{$fatura->id}/cancel-extra")->assertStatus(409);
        $this->assertSame(SaasInvoiceStatus::Pending, $fatura->fresh()->status);
    }

    public function test_cartao_recusado_nao_impede_cancelar_mas_tentativa_em_verificacao_sim(): void
    {
        Http::fake(['*/payments/pay_extra' => Http::response(['deleted' => true], 200)]);
        $fatura = $this->extraEmitida();
        $this->admin();

        $fatura->update(['card_charge_state' => 'processing', 'card_charge_attempted_at' => now()]);
        $this->postJson("/api/platform/saas-invoices/{$fatura->id}/cancel-extra")->assertStatus(409)->assertJsonPath('code', 'card_verifying');

        $fatura->update(['card_charge_state' => 'failed']);
        $this->postJson("/api/platform/saas-invoices/{$fatura->id}/cancel-extra")->assertOk()->assertJsonPath('status', 'cancelled');
    }

    public function test_cobranca_criada_depois_que_a_fatura_saiu_de_aberto_e_apagada_no_asaas(): void
    {
        Http::fake([
            '*/payments/pay_tarde' => Http::response(['deleted' => true], 200),
            '*/payments' => function () {
                // Enquanto o Asaas criava, a fatura deixou de estar em aberto.
                SaasInvoice::where('purpose', 'extra')->update(['status' => 'cancelled', 'cancelled_at' => now()]);

                return Http::response(['id' => 'pay_tarde', 'status' => 'PENDING'], 200);
            },
        ]);
        $this->admin();

        $id = $this->emitir()->assertCreated()->assertJsonPath('emitida', false)->json('id');

        Http::assertSent(fn ($r) => $r->method() === 'DELETE' && str_ends_with($r->url(), '/payments/pay_tarde'));
        $this->assertNull(SaasInvoice::find($id)->provider_payment_id);
        $this->assertDatabaseHas('saas_billing_audit_logs', ['event' => 'extra_invoice_remote_discarded']);
    }

    public function test_pagamento_de_outra_cobranca_com_a_mesma_referencia_fica_registrado(): void
    {
        $fatura = $this->extraEmitida('pending', 'pay_b');

        $this->webhook('evt_a', 'PAYMENT_RECEIVED', [
            'id' => 'pay_a', 'status' => 'RECEIVED', 'billingType' => 'PIX', 'value' => 450, 'externalReference' => "extra:{$fatura->id}",
        ]);

        // Não marca esta (ligada a pay_b) nem outra fatura como paga…
        $this->assertSame(SaasInvoiceStatus::Pending, $fatura->fresh()->status);
        $this->assertSame(0, SaasInvoice::where('status', 'paid')->count());
        // …mas fica na auditoria para a AW Code conferir.
        $log = SaasBillingAuditLog::where('event', 'extra_invoice_unmatched_payment')->first();
        $this->assertNotNull($log);
        $this->assertSame('pay_a', $log->meta['provider_payment_id']);
        $this->assertSame('PAYMENT_RECEIVED', $log->meta['event']);
    }

    public function test_reenvio_depois_do_vencimento_emite_com_vencimento_hoje(): void
    {
        $this->travelTo(Carbon::parse('2026-10-14 15:00', 'America/Sao_Paulo'));
        Http::fake([
            '*/payments?*' => Http::response(['data' => []], 200),
            '*/payments' => Http::response(['id' => 'pay_novo', 'status' => 'PENDING'], 200),
        ]);
        $fatura = $this->extraSemId(['due_at' => Carbon::parse('2026-10-10')]);

        EnviarCobrancaExtra::dispatchSync($fatura->id);

        Http::assertSent(fn ($r) => $r->method() === 'POST' && str_ends_with($r->url(), '/payments') && data_get($r->data(), 'dueDate') === '2026-10-14');
        $fatura->refresh();
        $this->assertSame(SaasInvoiceStatus::Pending, $fatura->status);
        $this->assertSame('pay_novo', $fatura->provider_payment_id);
        $this->assertSame('2026-10-14', $fatura->due_at->toDateString());
        $this->assertDatabaseHas('saas_invoice_events', ['saas_invoice_id' => $fatura->id, 'type' => 'due_date_adjusted']);
    }

    private function mensalVencida(string $id, array $o = []): SaasInvoice
    {
        return SaasInvoice::create(array_merge([
            'tenant_id' => $this->tenant->id, 'saas_subscription_id' => $this->sub->id, 'provider' => 'asaas',
            'provider_payment_id' => $id, 'amount' => '199.90', 'status' => 'expired', 'due_at' => now()->subDays(3), 'expired_at' => now()->subDays(2),
        ], $o));
    }

    public function test_vencimento_prorrogado_no_asaas_reabre_a_fatura_e_tira_do_atraso(): void
    {
        $this->sub->update(['status' => SaasSubscriptionStatus::PastDue, 'grace_period_ends_at' => now()->addDays(4)]);
        $mensal = $this->mensalVencida('pay_m');
        $novo = now()->addDays(10)->toDateString();

        $this->webhook('evt_pr', 'PAYMENT_UPDATED', ['id' => 'pay_m', 'status' => 'PENDING', 'subscription' => 'sub_1', 'value' => 199.9, 'dueDate' => $novo]);

        $mensal->refresh();
        $this->assertSame(SaasInvoiceStatus::Pending, $mensal->status);
        $this->assertNull($mensal->expired_at);
        $this->assertSame($novo, $mensal->due_at->toDateString());
        $this->assertDatabaseHas('saas_invoice_events', ['saas_invoice_id' => $mensal->id, 'type' => 'invoice_reopened']);
        $sub = $this->sub->fresh();
        $this->assertSame(SaasSubscriptionStatus::Active, $sub->status);
        $this->assertNull($sub->grace_period_ends_at);
    }

    public function test_vencimento_prorrogado_com_outra_vencida_mantem_o_atraso(): void
    {
        $this->sub->update(['status' => SaasSubscriptionStatus::PastDue, 'grace_period_ends_at' => now()->addDays(4)]);
        $mensal = $this->mensalVencida('pay_m');
        $this->mensalVencida('pay_outra', ['due_at' => now()->subDays(35)]);

        $this->webhook('evt_pr2', 'PAYMENT_UPDATED', ['id' => 'pay_m', 'status' => 'PENDING', 'subscription' => 'sub_1', 'dueDate' => now()->addDays(10)->toDateString()]);

        $this->assertSame(SaasInvoiceStatus::Pending, $mensal->fresh()->status);
        $this->assertSame(SaasSubscriptionStatus::PastDue, $this->sub->fresh()->status);
    }

    public function test_reconciliacao_da_assinatura_aplica_valor_ajustado_no_asaas(): void
    {
        $antiga = SaasInvoice::create([
            'tenant_id' => $this->tenant->id, 'saas_subscription_id' => $this->sub->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_m', 'amount' => '199.90', 'status' => 'pending', 'due_at' => now()->addDays(3),
        ]);
        $antiga->forceFill(['created_at' => now()->subDays(10)])->save(); // fora da janela da reconciliação por fatura
        Http::fake(['*/subscriptions/sub_1/payments' => Http::response(['data' => [
            ['id' => 'pay_m', 'status' => 'PENDING', 'value' => 79, 'dueDate' => now()->addDays(3)->toDateString(), 'subscription' => 'sub_1'],
        ]], 200)]);

        ReconcileSaasSubscriptionInvoices::dispatchSync($this->sub->id);

        $this->assertSame('79.00', $antiga->fresh()->amount);
    }

    public function test_validacao_da_extra_com_mensagem_propria_e_hoje_no_fuso_da_barbearia(): void
    {
        // 22h em Brasília = dia seguinte em UTC: vencer "hoje" continua valendo.
        $this->travelTo(Carbon::parse('2026-10-14 22:00', 'America/Sao_Paulo'));
        Http::fake(['*/payments' => Http::response(['id' => 'pay_hoje', 'status' => 'PENDING'], 200)]);
        $this->admin();

        $this->emitir(['valor' => 3])->assertUnprocessable()
            ->assertJsonPath('errors.valor.0', 'A cobrança precisa ser de pelo menos R$ 5,00.');
        $this->emitir(['vencimento' => '2026-10-13'])->assertUnprocessable()->assertJsonValidationErrorFor('vencimento');
        $this->emitir(['vencimento' => '2026-10-14'])->assertCreated()->assertJsonPath('emitida', true);
    }

    public function test_dono_so_ve_extra_depois_de_emitida_no_asaas(): void
    {
        $emitida = $this->extraEmitida();
        $recusada = $this->extraSemId(['status' => 'cancelled', 'description' => 'Recusada']);
        $incerta = $this->extraSemId(['description' => 'Incerta']);
        $this->atuarComoDono();

        $ids = collect($this->getJson('/api/billing')->assertOk()->json('invoices'))->pluck('id');
        $this->assertTrue($ids->contains($emitida->id));
        $this->assertFalse($ids->contains($recusada->id));
        $this->assertFalse($ids->contains($incerta->id));

        $lista = collect($this->getJson('/api/billing/invoices')->assertOk()->json('data'));
        $this->assertSame([$emitida->id], $lista->pluck('id')->all());
        // Extra não é de contrato nenhum: nada de "contrato anterior".
        $this->assertNull($lista->first()['currentContract']);
        $this->getJson("/api/billing/invoices/{$incerta->id}")->assertNotFound();
    }
}
