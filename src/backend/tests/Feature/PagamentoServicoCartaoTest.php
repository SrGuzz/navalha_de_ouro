<?php

namespace Tests\Feature;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\CustomerCard;
use App\Models\CustomerPaymentProfile;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Pagamento de serviço no cartão: à vista (sem parcelamento), com cartão da
 * carteira do cliente, confirmado na hora; recusa libera o horário; cancelar um
 * agendamento pago no cartão ESTORNA automaticamente (em vez de gerar crédito).
 */
class PagamentoServicoCartaoTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    private CustomerCard $card;

    private Agendamento $agendamento;

    protected function setUp(): void
    {
        parent::setUp();
        $this->garantirBarbeiro();
        $this->planoSaas();
        config()->set('payments.asaas.environment', 'sandbox');
        config()->set('payments.asaas.api_key', 'sandbox-key');
        $this->tenant->update(['online_payment_enabled' => true]);

        $conta = PaymentAccount::create([
            'provider' => 'asaas', 'access_token' => 'sandbox-key', 'status' => 'active',
            'pix_enabled' => true, 'credit_card_enabled' => true,
        ]);
        // creditos fixo em 0: a factory sorteia crédito inicial em ~12% dos clientes.
        $this->cliente = Cliente::factory()->create(['cpf' => '52998224725', 'email' => 'c@x.com', 'telefone' => '(31) 99999-9999', 'creditos' => 0]);
        CustomerPaymentProfile::create([
            'cliente_id' => $this->cliente->id, 'payment_account_id' => $conta->id,
            'provider' => 'asaas', 'provider_customer_id' => 'cus_1',
        ]);
        $this->card = CustomerCard::create([
            'cliente_id' => $this->cliente->id, 'payment_account_id' => $conta->id, 'provider' => 'asaas',
            'provider_token' => 'tok-seguro-1', 'brand' => 'Visa', 'last_four' => '4444',
            'expiry_month' => 5, 'expiry_year' => 2030, 'holder_name' => 'CLIENTE',
        ]);
        $servico = Servico::create([
            'id' => (string) Str::ulid(), 'nome' => 'Corte', 'duracao_min' => 30, 'preco' => 50,
            'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => false,
        ]);
        $this->agendamento = Agendamento::create([
            'id' => (string) Str::ulid(), 'cliente_id' => $this->cliente->id, 'cliente_nome' => $this->cliente->nome,
            'barbeiro_id' => 'b1', 'servico_id' => $servico->id, 'servico_nome' => 'Corte',
            'data' => now()->addDays(3)->toDateString(), 'inicio_min' => 600, 'duracao_min' => 30,
            'status' => 'agendado', 'pago' => false, 'assinante' => false, 'forma_pagamento' => 'cartao',
        ]);
        Sanctum::actingAs($this->cliente);
    }

    private function fakeAsaas(bool $recusarCobranca = false, bool $recusarEstorno = false): void
    {
        Http::fake(function (Request $r) use ($recusarCobranca, $recusarEstorno) {
            if ($r->method() === 'POST' && str_ends_with($r->url(), '/payments')) {
                return $recusarCobranca
                    ? Http::response(['errors' => [['code' => 'invalid_creditCard', 'description' => 'Transação não autorizada.']]], 400)
                    : Http::response(['id' => 'pay_card_1', 'status' => 'CONFIRMED'], 200);
            }
            if ($r->method() === 'POST' && preg_match('#/payments/[^/]+/refund$#', $r->url())) {
                return $recusarEstorno
                    ? Http::response(['errors' => [['code' => 'refund_error', 'description' => 'Não permitido.']]], 400)
                    : Http::response(['status' => 'REFUNDED'], 200);
            }
            if ($r->method() === 'DELETE' && preg_match('#/payments/[^/]+$#', $r->url())) {
                return Http::response(['deleted' => true], 200);
            }

            return Http::response([], 404);
        });
    }

    private function pagar(?string $cardId = null)
    {
        return $this->postJson("/api/agendamentos/{$this->agendamento->id}/pagamentos/cartao", ['cardId' => $cardId ?? $this->card->id]);
    }

    public function test_paga_a_vista_no_cartao_e_confirma_na_hora(): void
    {
        $this->fakeAsaas();

        $this->pagar()->assertCreated()
            ->assertJsonPath('status', 'paid')
            ->assertJsonPath('method', 'credit_card');

        $a = $this->agendamento->fresh();
        $this->assertSame('confirmado', $a->status);
        $this->assertTrue((bool) $a->pago);

        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/payments')
            && $r['billingType'] === 'CREDIT_CARD'
            && $r['creditCardToken'] === 'tok-seguro-1'
            && $r['customer'] === 'cus_1'
            && $r['value'] === 50.0
            // À vista: nenhum campo de parcelamento é enviado.
            && ! isset($r['installmentCount']) && ! isset($r['installmentValue']));
    }

    public function test_cartao_recusado_libera_o_horario_e_explica(): void
    {
        $this->fakeAsaas(recusarCobranca: true);

        $this->pagar()->assertUnprocessable()
            ->assertJsonPath('errors.pagamento.0', 'Pagamento recusado: Transação não autorizada. Tente outro cartão.');

        $this->assertSame('cancelado', $this->agendamento->fresh()->status);
        $this->assertSame(PaymentStatus::Failed, Payment::where('agendamento_id', $this->agendamento->id)->first()->status);
    }

    public function test_cancelar_agendamento_pago_no_cartao_estorna_em_vez_de_gerar_credito(): void
    {
        $this->fakeAsaas();
        $this->pagar()->assertCreated();

        $this->atuarComoDono();
        $this->patchJson("/api/agendamentos/{$this->agendamento->id}", ['status' => 'cancelado'])->assertOk();

        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/payments/pay_card_1/refund'));
        $payment = Payment::where('agendamento_id', $this->agendamento->id)->where('method', PaymentMethod::CreditCard)->first();
        $this->assertSame(PaymentStatus::Refunded, $payment->status);
        $this->assertNotNull($payment->refunded_at);
        $this->assertEquals(0, (float) $this->cliente->fresh()->creditos, 'estorno substitui o crédito');
        $this->assertSame('cancelado', $this->agendamento->fresh()->status);
    }

    public function test_estorno_recusado_nao_cancela_o_agendamento(): void
    {
        $this->fakeAsaas(recusarEstorno: true);
        $this->pagar()->assertCreated();

        $this->atuarComoDono();
        $this->patchJson("/api/agendamentos/{$this->agendamento->id}", ['status' => 'cancelado'])
            ->assertUnprocessable()
            ->assertJsonValidationErrorFor('pagamento');

        // Nada muda: nunca "cancelado sem devolver o dinheiro".
        $this->assertSame('confirmado', $this->agendamento->fresh()->status);
        $this->assertSame(PaymentStatus::Paid, Payment::where('agendamento_id', $this->agendamento->id)->first()->status);
    }

    // ----- PIX: mesmo estorno automático ---------------------------------------

    private function pixDoAgendamento(PaymentStatus $status): Payment
    {
        $this->agendamento->update($status === PaymentStatus::Paid
            ? ['status' => 'confirmado', 'pago' => true, 'forma_pagamento' => 'pix']
            : ['status' => 'aguardando_pagamento', 'forma_pagamento' => 'pix']);

        return Payment::create([
            'agendamento_id' => $this->agendamento->id, 'cliente_id' => $this->cliente->id,
            'payment_account_id' => $this->card->payment_account_id, 'provider' => 'asaas',
            'amount' => '50.00', 'platform_fee' => '0.00', 'net_amount' => '50.00',
            'method' => PaymentMethod::Pix, 'status' => $status, 'provider_payment_id' => 'pay_pix_1',
            'paid_at' => $status === PaymentStatus::Paid ? now() : null,
        ]);
    }

    public function test_cancelar_agendamento_pago_no_pix_estorna_em_vez_de_gerar_credito(): void
    {
        $this->fakeAsaas();
        $pix = $this->pixDoAgendamento(PaymentStatus::Paid);

        $this->atuarComoDono();
        $this->patchJson("/api/agendamentos/{$this->agendamento->id}", ['status' => 'cancelado'])->assertOk();

        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/payments/pay_pix_1/refund'));
        $this->assertSame(PaymentStatus::Refunded, $pix->fresh()->status);
        $this->assertEquals(0, (float) $this->cliente->fresh()->creditos, 'estorno substitui o crédito');
        $this->assertSame('cancelado', $this->agendamento->fresh()->status);
    }

    public function test_estorno_do_pix_recusado_nao_cancela_o_agendamento(): void
    {
        $this->fakeAsaas(recusarEstorno: true);
        $pix = $this->pixDoAgendamento(PaymentStatus::Paid);

        $this->atuarComoDono();
        $this->patchJson("/api/agendamentos/{$this->agendamento->id}", ['status' => 'cancelado'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.pagamento.0', 'Não foi possível estornar o pagamento no PIX agora. O agendamento não foi cancelado — tente novamente em instantes.');

        $this->assertSame('confirmado', $this->agendamento->fresh()->status);
        $this->assertSame(PaymentStatus::Paid, $pix->fresh()->status);
    }

    public function test_pix_pendente_e_cancelado_no_provider_ao_cancelar(): void
    {
        $this->fakeAsaas();
        $pix = $this->pixDoAgendamento(PaymentStatus::Pending);

        $this->atuarComoDono();
        $this->patchJson("/api/agendamentos/{$this->agendamento->id}", ['status' => 'cancelado'])->assertOk();

        // O QR não pode mais ser pago depois do cancelamento.
        Http::assertSent(fn (Request $r) => $r->method() === 'DELETE' && str_ends_with($r->url(), '/payments/pay_pix_1'));
        Http::assertNotSent(fn (Request $r) => str_contains($r->url(), '/refund'));
        $this->assertSame(PaymentStatus::Cancelled, $pix->fresh()->status);
        $this->assertEquals(0, (float) $this->cliente->fresh()->creditos);
    }

    public function test_pago_fora_do_sistema_continua_gerando_credito(): void
    {
        $this->fakeAsaas();
        // Marcado como pago no balcão: não há cobrança online para estornar.
        $this->agendamento->update(['status' => 'confirmado', 'pago' => true, 'forma_pagamento' => 'local']);

        $this->atuarComoDono();
        $this->patchJson("/api/agendamentos/{$this->agendamento->id}", ['status' => 'cancelado'])->assertOk();

        // Nada vai ao Asaas (o cancelamento só dispara a notificação de WhatsApp).
        Http::assertNotSent(fn (Request $r) => str_contains($r->url(), '/payments'));
        $this->assertEquals(50, (float) $this->cliente->fresh()->creditos);
    }

    public function test_so_o_proprio_cliente_paga_e_com_o_proprio_cartao(): void
    {
        $this->fakeAsaas();
        $outro = Cliente::factory()->create();
        $cartaoDoOutro = CustomerCard::create([
            'cliente_id' => $outro->id, 'payment_account_id' => $this->card->payment_account_id, 'provider' => 'asaas',
            'provider_token' => 'tok-outro', 'last_four' => '1111', 'expiry_month' => 1, 'expiry_year' => 2030, 'holder_name' => 'OUTRO',
        ]);

        $this->pagar($cartaoDoOutro->id)->assertNotFound();

        Sanctum::actingAs($outro);
        $this->pagar()->assertNotFound();

        Http::assertNothingSent();
    }

    public function test_metodos_disponiveis_refletem_a_conta_de_recebimento(): void
    {
        $this->getJson('/api/pagamentos/metodos')->assertOk()->assertExactJson(['pix' => true, 'cartao' => true, 'sinalObrigatorio' => false, 'local' => true, 'bloqueado' => false]);

        // Com o serviço, informa o valor que será cobrado (cheio ou sinal).
        $this->getJson("/api/pagamentos/metodos?servicoId={$this->agendamento->servico_id}")->assertOk()->assertJsonPath('valor', 50);
        $this->tenant->update(['require_deposit' => true, 'deposit_type' => 'percentage', 'deposit_value' => '30']);
        $this->getJson("/api/pagamentos/metodos?servicoId={$this->agendamento->servico_id}")->assertOk()->assertJsonPath('valor', 15);

        $this->tenant->update(['online_payment_enabled' => false]);
        $this->getJson('/api/pagamentos/metodos')->assertOk()->assertExactJson(['pix' => false, 'cartao' => false, 'sinalObrigatorio' => false, 'local' => true, 'bloqueado' => false]);
    }

    public function test_selo_do_whatsapp_reflete_se_o_envio_esta_configurado(): void
    {
        $this->atuarComoDono();

        config()->set('whatsapp.platform.phone_number_id', 'PN');
        config()->set('whatsapp.platform.access_token', 'TOKEN');
        $this->getJson('/api/configuracoes/whatsapp')->assertOk()
            ->assertJsonPath('mode', 'platform')
            ->assertJsonPath('configured', true)
            ->assertJsonMissing(['access_token' => 'TOKEN']);

        config()->set('whatsapp.platform.access_token', null);
        $this->getJson('/api/configuracoes/whatsapp')->assertOk()->assertJsonPath('configured', false);
    }
}
