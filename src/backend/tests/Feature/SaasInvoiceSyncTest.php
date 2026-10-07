<?php

namespace Tests\Feature;

use App\Enums\SaasInvoiceStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Events\SaasInvoicePaid;
use App\Models\Payment;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\SaasSubscriptionSynchronizer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Tests\TestCase;

/**
 * Fase F — sincronização de faturas SaaS (webhook + reconciliação pela MESMA
 * regra) e SEPARAÇÃO do domínio de pagamentos das barbearias.
 */
class SaasInvoiceSyncTest extends TestCase
{
    use RefreshDatabase;

    private SaasPlan $plano;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('saas_billing.asaas.webhook_token', 'SAASWH');
        $this->plano = SaasPlan::create([
            'nome' => 'Pro', 'slug' => 'pro-'.uniqid(), 'preco' => '129.90', 'billing_interval' => 'monthly',
            'trial_days' => 0, 'allow_custom_whatsapp' => false, 'allow_online_payments' => true, 'features' => [], 'ativo' => true,
        ]);
    }

    private function assinatura(Tenant $tenant, string $providerSubId, SaasSubscriptionStatus $status = SaasSubscriptionStatus::Trialing): SaasSubscription
    {
        return SaasSubscription::create([
            'tenant_id' => $tenant->id, 'saas_plan_id' => $this->plano->id, 'provider' => 'asaas',
            'provider_subscription_id' => $providerSubId, 'status' => $status, 'current_period_end' => now()->addDays(5),
        ]);
    }

    private function invoice(SaasSubscription $sub, string $providerPaymentId, ?string $dueAt = null): SaasInvoice
    {
        return SaasInvoice::create([
            'tenant_id' => $sub->tenant_id, 'saas_subscription_id' => $sub->id, 'provider' => 'asaas',
            'provider_payment_id' => $providerPaymentId, 'amount' => '129.90', 'status' => 'pending', 'due_at' => $dueAt,
        ]);
    }

    private function saasWebhook(array $payload)
    {
        return $this->postJson('/api/webhooks/saas-billing/asaas', $payload, ['asaas-access-token' => 'SAASWH']);
    }

    private function evento(string $event, string $paymentId, string $subId, ?string $eventId = null): array
    {
        return array_filter([
            'id' => $eventId, 'event' => $event,
            'payment' => ['id' => $paymentId, 'subscription' => $subId, 'value' => 129.90, 'status' => 'RECEIVED'],
        ]);
    }

    public function test_pagamento_da_invoice_ativa_a_subscription(): void
    {
        $sub = $this->assinatura($this->tenant, 'sub_1', SaasSubscriptionStatus::PastDue);
        $inv = $this->invoice($sub, 'inv_1');

        app(SaasSubscriptionSynchronizer::class)->syncInvoice($inv->id, SaasInvoiceStatus::Paid);

        $this->assertSame(SaasSubscriptionStatus::Active, $sub->refresh()->status);
        $this->assertSame(SaasInvoiceStatus::Paid, $inv->refresh()->status);
        $this->assertNotNull($inv->paid_at);
    }

    public function test_webhook_ativa_e_e_idempotente(): void
    {
        Event::fake([SaasInvoicePaid::class]);
        $sub = $this->assinatura($this->tenant, 'sub_1');
        $payload = $this->evento('PAYMENT_RECEIVED', 'inv_1', 'sub_1', 'evt_1');

        $this->saasWebhook($payload)->assertOk();
        $this->saasWebhook($payload)->assertOk();

        Event::assertDispatchedTimes(SaasInvoicePaid::class, 1);
        $this->assertSame(1, SaasInvoice::where('provider_payment_id', 'inv_1')->count());
        $this->assertSame(SaasSubscriptionStatus::Active, $sub->refresh()->status);
        // Separação: webhook de billing NÃO cria Payment de agendamento.
        $this->assertSame(0, Payment::withoutGlobalScope(TenantScope::class)->count());
    }

    public function test_webhook_e_reconciliacao_nao_duplicam(): void
    {
        Event::fake([SaasInvoicePaid::class]);
        $sub = $this->assinatura($this->tenant, 'sub_1');
        $inv = $this->invoice($sub, 'inv_1');
        $sync = app(SaasSubscriptionSynchronizer::class);

        $sync->syncInvoice($inv->id, SaasInvoiceStatus::Paid);
        $sync->syncInvoice($inv->id, SaasInvoiceStatus::Paid);

        Event::assertDispatchedTimes(SaasInvoicePaid::class, 1);
    }

    public function test_cobrancas_distintas_do_mesmo_vencimento_nao_renovam_duas_vezes(): void
    {
        $sub = $this->assinatura($this->tenant, 'sub_1', SaasSubscriptionStatus::Active);
        $fimInicial = $sub->current_period_end->copy();
        $vencimento = now()->addDays(5)->toDateString();
        $primeira = $this->invoice($sub, 'inv_ciclo_a', $vencimento);
        $duplicada = $this->invoice($sub, 'inv_ciclo_b', $vencimento);
        $sync = app(SaasSubscriptionSynchronizer::class);

        $sync->syncInvoice($primeira->id, SaasInvoiceStatus::Paid);
        $fimAposPrimeira = $sub->fresh()->current_period_end->copy();
        $sync->syncInvoice($duplicada->id, SaasInvoiceStatus::Paid);

        // Período ancorado no VENCIMENTO da fatura (não na hora do pagamento).
        $this->assertSame($this->plano->billingInterval()->advance($fimInicial)->toDateString(), $fimAposPrimeira->toDateString());
        $this->assertTrue($sub->fresh()->current_period_end->equalTo($fimAposPrimeira));
        $this->assertSame(SaasInvoiceStatus::Paid, $duplicada->fresh()->status);
        $this->assertDatabaseHas('saas_billing_audit_logs', [
            'saas_subscription_id' => $sub->id,
            'event' => 'duplicate_billing_cycle_ignored',
        ]);
    }

    public function test_segunda_cobranca_de_outro_ciclo_renova_mesma_assinatura(): void
    {
        $sub = $this->assinatura($this->tenant, 'sub_recorrente', SaasSubscriptionStatus::Active);
        $primeira = $this->invoice($sub, 'inv_mes_1', now()->addDays(5)->toDateString());
        $segunda = $this->invoice($sub, 'inv_mes_2', now()->addMonth()->addDays(5)->toDateString());
        $sync = app(SaasSubscriptionSynchronizer::class);

        $sync->syncInvoice($primeira->id, SaasInvoiceStatus::Paid);
        $fimAposPrimeira = $sub->fresh()->current_period_end->copy();
        $sync->syncInvoice($segunda->id, SaasInvoiceStatus::Paid);

        $this->assertTrue($sub->fresh()->current_period_end->equalTo(
            $this->plano->billingInterval()->advance($fimAposPrimeira)
        ));
        $this->assertSame('sub_recorrente', $sub->fresh()->provider_subscription_id);
    }

    public function test_tenant_a_nunca_altera_subscription_de_b(): void
    {
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        $subA = $this->assinatura($this->tenant, 'sub_a');
        $invA = $this->invoice($subA, 'inv_a');
        $subB = $this->assinatura($tenantB, 'sub_b');
        $invB = $this->invoice($subB, 'inv_b');

        app(SaasSubscriptionSynchronizer::class)->syncInvoice($invB->id, SaasInvoiceStatus::Paid);

        $this->assertSame(SaasSubscriptionStatus::Active, $subB->refresh()->status);
        $this->assertSame(SaasSubscriptionStatus::Trialing, $subA->refresh()->status);
        $this->assertSame(SaasInvoiceStatus::Pending, $invA->refresh()->status);
    }

    public function test_payment_de_agendamento_nao_altera_saas_subscription(): void
    {
        config()->set('payments.asaas.webhook_token', 'PAYWH');
        $sub = $this->assinatura($this->tenant, 'sub_1');

        // Pagamento de agendamento (domínio cliente → barbearia).
        app(CurrentTenant::class)->run($this->tenant, fn () => Payment::create([
            'provider' => 'asaas', 'provider_payment_id' => 'pay_1', 'amount' => '30.00',
            'platform_fee' => '0.00', 'net_amount' => '30.00', 'method' => 'pix', 'status' => 'pending',
        ]));

        $this->postJson('/api/webhooks/payments/asaas', [
            'event' => 'PAYMENT_RECEIVED', 'payment' => ['id' => 'pay_1', 'status' => 'RECEIVED'],
        ], ['asaas-access-token' => 'PAYWH'])->assertOk();

        // Assinatura SaaS intacta e nenhuma SaasInvoice criada.
        $this->assertSame(SaasSubscriptionStatus::Trialing, $sub->refresh()->status);
        $this->assertSame(0, SaasInvoice::count());
    }
}
