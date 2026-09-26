<?php

namespace Tests\Feature;

use App\Enums\PaymentStatus;
use App\Events\PaymentPaid;
use App\Models\Agendamento;
use App\Models\Payment;
use App\Models\PaymentWebhookEvent;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * Fase E — webhook de pagamentos. Fonte da verdade do status, fora do
 * ResolveTenant (tenant vem do pagamento), idempotente e isolado por tenant.
 */
class PaymentWebhookTest extends TestCase
{
    use RefreshDatabase;

    private const TOKEN = 'WHTOKEN';

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('payments.asaas.webhook_token', self::TOKEN);
    }

    private function pagamento(Tenant $tenant, string $providerPaymentId, ?string $agendamentoId = null): Payment
    {
        return app(CurrentTenant::class)->run($tenant, fn () => Payment::create([
            'agendamento_id' => $agendamentoId, 'provider' => 'asaas',
            'provider_payment_id' => $providerPaymentId, 'amount' => '30.00',
            'platform_fee' => '0.00', 'net_amount' => '30.00', 'method' => 'pix', 'status' => 'pending',
        ]));
    }

    private function recarregar(string $paymentId): Payment
    {
        return Payment::withoutGlobalScope(TenantScope::class)->find($paymentId);
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(string $event, string $providerPaymentId, string $status = 'RECEIVED', ?string $eventId = null): array
    {
        return array_filter([
            'id' => $eventId,
            'event' => $event,
            'payment' => ['id' => $providerPaymentId, 'status' => $status],
        ]);
    }

    private function enviar(array $payload, array $headers = ['asaas-access-token' => self::TOKEN], string $host = '')
    {
        return $this->postJson($host.'/api/webhooks/payments/asaas', $payload, $headers);
    }

    public function test_webhook_valido_atualiza_payment(): void
    {
        $p = $this->pagamento($this->tenant, 'pay_1');

        $this->enviar($this->payload('PAYMENT_RECEIVED', 'pay_1'))->assertOk();

        $fresco = $this->recarregar($p->id);
        $this->assertSame(PaymentStatus::Paid, $fresco->status);
        $this->assertNotNull($fresco->paid_at);
    }

    public function test_webhook_duplicado_nao_duplica_processamento(): void
    {
        Event::fake([PaymentPaid::class]);
        $this->pagamento($this->tenant, 'pay_1');
        $payload = $this->payload('PAYMENT_RECEIVED', 'pay_1', eventId: 'evt_1');

        $this->enviar($payload)->assertOk();
        $this->enviar($payload)->assertOk();

        Event::assertDispatchedTimes(PaymentPaid::class, 1);
        $this->assertSame(1, PaymentWebhookEvent::where('dedup_key', 'evt_1')->count());
    }

    public function test_evento_de_outro_payment_nao_altera_registro_incorreto(): void
    {
        $p1 = $this->pagamento($this->tenant, 'pay_1');
        $p2 = $this->pagamento($this->tenant, 'pay_2');

        $this->enviar($this->payload('PAYMENT_RECEIVED', 'pay_2'))->assertOk();

        $this->assertSame(PaymentStatus::Paid, $this->recarregar($p2->id)->status);
        $this->assertSame(PaymentStatus::Pending, $this->recarregar($p1->id)->status);
    }

    public function test_payment_de_a_nunca_altera_appointment_de_b(): void
    {
        Queue::fake();
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');

        $agA = app(CurrentTenant::class)->run($this->tenant, fn () => Agendamento::create([
            'id' => 'ag-a', 'barbeiro_id' => $this->barbeiroId(), 'servico_nome' => 'Corte', 'data' => '2030-01-01',
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'aguardando_pagamento', 'cliente_id' => $this->garantirCliente('c-a')->id,
        ]));
        $agB = app(CurrentTenant::class)->run($tenantB, fn () => Agendamento::create([
            'id' => 'ag-b', 'barbeiro_id' => $this->barbeiroId(), 'servico_nome' => 'Corte', 'data' => '2030-01-01',
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'agendado',
        ]));
        $this->pagamento($this->tenant, 'pay_a', 'ag-a');

        $this->enviar($this->payload('PAYMENT_RECEIVED', 'pay_a'))->assertOk();

        $statusA = app(CurrentTenant::class)->run($this->tenant, fn () => Agendamento::find('ag-a')->status);
        $statusB = app(CurrentTenant::class)->run($tenantB, fn () => Agendamento::find('ag-b')->status);
        $this->assertSame('confirmado', $statusA);   // A confirmado (auto_confirm padrão)
        $this->assertSame('agendado', $statusB);      // B intacto
    }

    public function test_webhook_funciona_sem_resolve_tenant(): void
    {
        $p = $this->pagamento($this->tenant, 'pay_1');
        app(CurrentTenant::class)->forget();

        // Subdomínio inexistente: se houvesse ResolveTenant, daria 404.
        $this->enviar($this->payload('PAYMENT_RECEIVED', 'pay_1'), host: 'http://naoexiste.'.config('tenant.domain'))
            ->assertOk();

        $this->assertSame(PaymentStatus::Paid, $this->recarregar($p->id)->status);
    }

    public function test_webhook_sem_token_e_rejeitado(): void
    {
        $p = $this->pagamento($this->tenant, 'pay_1');

        $this->enviar($this->payload('PAYMENT_RECEIVED', 'pay_1'), headers: [])->assertForbidden();

        $this->assertSame(PaymentStatus::Pending, $this->recarregar($p->id)->status);
    }
}
