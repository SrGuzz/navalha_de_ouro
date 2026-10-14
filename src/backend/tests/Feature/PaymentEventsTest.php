<?php

namespace Tests\Feature;

use App\Events\PaymentPaid;
use App\Jobs\SendAppointmentWhatsApp;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\Payment;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * Fase E — PaymentPaid → ConfirmAppointment. Payment e WhatsApp desacoplados: a
 * confirmação só ocorre quando o tenant configurou auto_confirm_after_payment.
 */
class PaymentEventsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Queue::fake(); // não executa o Job de WhatsApp de confirmação
    }

    private function agendamentoComPagamento(): Payment
    {
        return app(CurrentTenant::class)->run($this->tenant, function () {
            $cliente = Cliente::factory()->create(['telefone' => '11999990000']);
            $ag = Agendamento::factory()->create([
                'cliente_id' => $cliente->id, 'status' => 'aguardando_pagamento',
            ]);

            return Payment::create([
                'agendamento_id' => $ag->id, 'cliente_id' => $cliente->id, 'provider' => 'asaas',
                'amount' => '30.00', 'platform_fee' => '0.00', 'net_amount' => '30.00',
                'method' => 'pix', 'status' => 'paid', 'paid_at' => now(),
            ]);
        });
    }

    public function test_confirma_appointment_quando_configurado(): void
    {
        $this->tenant->update(['auto_confirm_after_payment' => true]);
        $payment = $this->agendamentoComPagamento();

        PaymentPaid::dispatch($this->tenant->id, $payment->id);

        $ag = app(CurrentTenant::class)->run($this->tenant, fn () => Agendamento::find($payment->agendamento_id));
        $this->assertSame('confirmado', $ag->status);
        $this->assertTrue((bool) $ag->pago);
        // Sem mensagem de confirmação no WhatsApp: o cliente recebe só o lembrete.
        Queue::assertNotPushed(SendAppointmentWhatsApp::class);
    }

    public function test_nao_confirma_quando_desativado(): void
    {
        $this->tenant->update(['auto_confirm_after_payment' => false]);
        $payment = $this->agendamentoComPagamento();

        PaymentPaid::dispatch($this->tenant->id, $payment->id);

        $ag = app(CurrentTenant::class)->run($this->tenant, fn () => Agendamento::find($payment->agendamento_id));
        $this->assertSame('aguardando_pagamento', $ag->status);
        Queue::assertNotPushed(SendAppointmentWhatsApp::class);
    }
}
