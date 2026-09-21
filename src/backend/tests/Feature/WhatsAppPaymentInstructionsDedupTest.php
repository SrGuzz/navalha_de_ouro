<?php

namespace Tests\Feature;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Enums\WhatsAppTemplate;
use App\Jobs\SendPaymentInstructionsWhatsApp;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\Payment;
use App\Models\WhatsAppMessage;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class WhatsAppPaymentInstructionsDedupTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('whatsapp.platform.provider', 'meta');
        config()->set('whatsapp.platform.phone_number_id', 'PLATFORM_PN');
        config()->set('whatsapp.platform.access_token', 'PLATFORM_TOKEN');
        Http::fake(fn () => Http::response([
            'messages' => [['id' => 'wamid.'.uniqid('', true)]],
        ], 200));
    }

    public function test_mesma_cobranca_processada_duas_vezes_envia_uma_unica_mensagem(): void
    {
        [$agendamento, $payment] = $this->agendamentoEPagamento();
        $job = new SendPaymentInstructionsWhatsApp($this->tenant->id, $payment->id);

        $job->handle();
        $job->handle();

        Http::assertSentCount(1);
        app(CurrentTenant::class)->run($this->tenant, function () use ($agendamento, $payment) {
            $this->assertSame(
                1,
                WhatsAppMessage::where('agendamento_id', $agendamento->id)
                    ->where('template_name', WhatsAppTemplate::PaymentInstructions->value)
                    ->count(),
            );
            $this->assertSame(
                "payment_instructions:{$payment->id}",
                WhatsAppMessage::first()->deduplication_key,
            );
        });
    }

    public function test_nova_cobranca_do_mesmo_agendamento_pode_enviar_nova_mensagem(): void
    {
        [, $primeiroPagamento] = $this->agendamentoEPagamento();
        $segundoPagamento = app(CurrentTenant::class)->run($this->tenant, fn () => Payment::create([
            'agendamento_id' => $primeiroPagamento->agendamento_id,
            'cliente_id' => $primeiroPagamento->cliente_id,
            'provider' => 'asaas',
            'provider_payment_id' => 'pay_2',
            'amount' => '10.00',
            'platform_fee' => '0.00',
            'net_amount' => '10.00',
            'method' => PaymentMethod::Pix,
            'status' => PaymentStatus::Pending,
            'pix_payload' => 'PIX-2',
        ]));

        (new SendPaymentInstructionsWhatsApp($this->tenant->id, $primeiroPagamento->id))->handle();
        (new SendPaymentInstructionsWhatsApp($this->tenant->id, $segundoPagamento->id))->handle();

        Http::assertSentCount(2);
    }

    /** @return array{Agendamento, Payment} */
    private function agendamentoEPagamento(): array
    {
        return app(CurrentTenant::class)->run($this->tenant, function () {
            $cliente = Cliente::factory()->create([
                'nome' => 'Albert Teste',
                'telefone' => '31998663664',
            ]);
            $agendamento = Agendamento::factory()->create([
                'cliente_id' => $cliente->id,
                'cliente_nome' => $cliente->nome,
                'servico_nome' => 'Corte',
            ]);
            $payment = Payment::create([
                'agendamento_id' => $agendamento->id,
                'cliente_id' => $cliente->id,
                'provider' => 'asaas',
                'provider_payment_id' => 'pay_1',
                'amount' => '10.00',
                'platform_fee' => '0.00',
                'net_amount' => '10.00',
                'method' => PaymentMethod::Pix,
                'status' => PaymentStatus::Pending,
                'pix_payload' => 'PIX-1',
            ]);

            return [$agendamento, $payment];
        });
    }
}
