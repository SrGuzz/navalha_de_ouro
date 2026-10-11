<?php

namespace Tests\Feature;

use App\Enums\DepositType;
use App\Enums\PaymentStatus;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\Servico;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Payments\PaymentManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use App\Jobs\ExpirePixPayment;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * Fase E — PaymentManager cria a cobrança PIX pela conta do tenant, isolando
 * providers/contas. Nenhuma chamada real: Http::fake intercepta o Asaas.
 */
class PaymentManagerTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('payments.asaas.environment', 'sandbox');
    }

    private function fakeAsaasOk(): void
    {
        Http::fake([
            '*/customers' => Http::response(['id' => 'cus_1'], 200),
            '*/payments/*/pixQrCode' => Http::response(['payload' => 'PIXCOPIACOLA', 'encodedImage' => 'QRBASE64', 'expirationDate' => '2030-01-01 00:00:00'], 200),
            '*/payments' => Http::response(['id' => 'pay_1', 'status' => 'PENDING'], 200),
        ]);
    }

    private function conta(Tenant $tenant, string $token): PaymentAccount
    {
        return app(CurrentTenant::class)->run($tenant, fn () => PaymentAccount::create([
            'provider' => 'asaas', 'access_token' => $token, 'status' => 'active',
        ]));
    }

    private function agendamentoComServico(Tenant $tenant, string $precoReais): Agendamento
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($precoReais) {
            $servico = Servico::create([
                'nome' => 'Corte', 'duracao_min' => 30, 'preco' => $precoReais, 'comissao_pct' => 50,
            ]);
            $cliente = Cliente::factory()->create(['telefone' => '11999990000']);

            return Agendamento::factory()->create([
                'cliente_id' => $cliente->id, 'servico_id' => $servico->id,
                'servico_nome' => 'Corte', 'status' => 'agendado',
            ]);
        });
    }

    public function test_cria_cobranca_pix_pela_conta_do_tenant(): void
    {
        $this->fakeAsaasOk();
        $this->conta($this->tenant, 'KEY_A');
        $ag = $this->agendamentoComServico($this->tenant, '100.00');

        $payment = PaymentManager::for($this->tenant)->createPixPayment($ag);

        $this->assertSame(PaymentStatus::Pending, $payment->status);
        $this->assertSame('pay_1', $payment->provider_payment_id);
        $this->assertSame('PIXCOPIACOLA', $payment->pix_payload);
        $this->assertSame('QRBASE64', $payment->pix_qr_code);
        $this->assertSame('asaas', $payment->provider); // provider correto
        Http::assertSent(fn ($req) => str_contains($req->url(), 'sandbox.asaas.com')
            && $req->hasHeader('access_token', 'KEY_A'));
    }

    public function test_prazo_do_pix_e_o_da_barbearia_e_nao_a_validade_do_qr(): void
    {
        // O QR do Asaas vale até 2030: o contador do cliente não pode virar "525660:48".
        $this->freezeTime();
        $this->fakeAsaasOk();
        $this->conta($this->tenant, 'KEY_A');

        $payment = PaymentManager::for($this->tenant)->createPixPayment($this->agendamentoComServico($this->tenant, '100.00'));

        $minutos = now()->diffInMinutes($payment->expires_at);
        $this->assertGreaterThan(0, $minutos);
        $this->assertLessThanOrEqual(24 * 60, $minutos);
    }

    public function test_criar_o_pix_agenda_a_expiracao_para_o_fim_do_prazo(): void
    {
        Queue::fake();
        $this->fakeAsaasOk();
        $this->conta($this->tenant, 'KEY_A');

        $payment = PaymentManager::for($this->tenant)->createPixPayment($this->agendamentoComServico($this->tenant, '100.00'));

        Queue::assertPushed(ExpirePixPayment::class, fn ($job) => $job->paymentId === $payment->id
            && $job->delay instanceof \DateTimeInterface && $payment->expires_at->equalTo($job->delay));
    }

    public function test_qr_que_vence_antes_do_prazo_da_barbearia_encurta_o_prazo(): void
    {
        $this->freezeTime();
        $venceAntes = now()->addMinutes(5)->startOfSecond();
        Http::fake([
            '*/customers' => Http::response(['id' => 'cus_1'], 200),
            '*/payments/*/pixQrCode' => Http::response(['payload' => 'PIX', 'encodedImage' => 'QR', 'expirationDate' => $venceAntes->format('Y-m-d H:i:s')], 200),
            '*/payments' => Http::response(['id' => 'pay_1', 'status' => 'PENDING'], 200),
        ]);
        $this->conta($this->tenant, 'KEY_A');

        $payment = PaymentManager::for($this->tenant)->createPixPayment($this->agendamentoComServico($this->tenant, '100.00'));

        $this->assertTrue($payment->expires_at->equalTo($venceAntes));
    }

    public function test_envia_o_cpf_do_cliente_ao_criar_o_customer(): void
    {
        $this->fakeAsaasOk();
        $this->conta($this->tenant, 'KEY_A');
        $ag = app(CurrentTenant::class)->run($this->tenant, function () {
            $servico = Servico::create(['nome' => 'Corte', 'duracao_min' => 30, 'preco' => '100.00', 'comissao_pct' => 50]);
            $cliente = Cliente::factory()->create(['telefone' => '11999990000', 'cpf' => '11144477735']);

            return Agendamento::factory()->create([
                'cliente_id' => $cliente->id, 'servico_id' => $servico->id, 'servico_nome' => 'Corte', 'status' => 'agendado',
            ]);
        });

        PaymentManager::for($this->tenant)->createPixPayment($ag);

        // O Asaas exige CPF/CNPJ do pagador — ele precisa ir no customer.
        Http::assertSent(fn ($req) => str_ends_with($req->url(), '/customers')
            && data_get($req->data(), 'cpfCnpj') === '11144477735');
    }

    public function test_sem_cpf_falha_com_excecao_de_documento(): void
    {
        $this->fakeAsaasOk();
        $this->conta($this->tenant, 'KEY_A');
        $ag = app(CurrentTenant::class)->run($this->tenant, function () {
            $servico = Servico::create(['nome' => 'Corte', 'duracao_min' => 30, 'preco' => '100.00', 'comissao_pct' => 50]);
            $cliente = Cliente::factory()->create(['telefone' => '11999990000', 'cpf' => null]);

            return Agendamento::factory()->create([
                'cliente_id' => $cliente->id, 'servico_id' => $servico->id, 'servico_nome' => 'Corte', 'status' => 'agendado',
            ]);
        });

        $this->expectException(\App\Support\Payments\PaymentNeedsDocumentException::class);
        PaymentManager::for($this->tenant)->createPixPayment($ag);
    }

    public function test_tenant_a_nunca_usa_conta_de_b(): void
    {
        $this->fakeAsaasOk();
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        $this->conta($this->tenant, 'KEY_A');
        $this->conta($tenantB, 'KEY_B');
        $ag = $this->agendamentoComServico($this->tenant, '80.00');

        PaymentManager::for($this->tenant)->createPixPayment($ag);

        Http::assertSent(fn ($req) => $req->hasHeader('access_token', 'KEY_A'));
        Http::assertNotSent(fn ($req) => $req->hasHeader('access_token', 'KEY_B'));
    }

    public function test_payment_recebe_tenant_id_correto(): void
    {
        $this->fakeAsaasOk();
        $this->conta($this->tenant, 'KEY_A');
        $ag = $this->agendamentoComServico($this->tenant, '100.00');

        $payment = PaymentManager::for($this->tenant)->createPixPayment($ag);

        $this->assertSame($this->tenant->id, $payment->tenant_id);
    }

    public function test_valor_cobranca_total_correto(): void
    {
        $this->fakeAsaasOk();
        $this->conta($this->tenant, 'KEY_A');
        $ag = $this->agendamentoComServico($this->tenant, '100.00'); // sem sinal → total

        $payment = PaymentManager::for($this->tenant)->createPixPayment($ag);

        $this->assertSame('100.00', $payment->amount);
        // Valor enviado ao Asaas é 100.
        Http::assertSent(fn ($req) => ! str_contains($req->url(), 'pixQrCode')
            && str_ends_with($req->url(), '/payments')
            && (float) data_get($req->data(), 'value') === 100.0);
    }

    public function test_sinal_percentual_reflete_no_valor_da_cobranca(): void
    {
        $this->fakeAsaasOk();
        $this->tenant->update(['require_deposit' => true, 'deposit_type' => DepositType::Percentage, 'deposit_value' => '30']);
        $this->conta($this->tenant, 'KEY_A');
        $ag = $this->agendamentoComServico($this->tenant, '100.00');

        $payment = PaymentManager::for($this->tenant)->createPixPayment($ag);

        $this->assertSame('30.00', $payment->amount); // 30% de 100
        $this->assertSame('30.00', $payment->net_amount);
        $this->assertSame('0.00', $payment->platform_fee);
    }

    public function test_falha_do_provider_e_registrada(): void
    {
        Http::fake([
            '*/customers' => Http::response(['id' => 'cus_1'], 200),
            '*/payments' => Http::response(['errors' => [['code' => 'invalid', 'description' => 'erro']]], 400),
        ]);
        $this->conta($this->tenant, 'KEY_A');
        $ag = $this->agendamentoComServico($this->tenant, '100.00');

        $payment = PaymentManager::for($this->tenant)->createPixPayment($ag);

        $this->assertSame(PaymentStatus::Failed, $payment->status);
        $this->assertNull($payment->provider_payment_id);
        $this->assertSame('cancelado', $ag->fresh()->status);
    }

    public function test_qr_ausente_falha_cancela_cobranca_remota_e_libera_horario(): void
    {
        Http::fake([
            '*/customers' => Http::response(['id' => 'cus_1'], 200),
            '*/payments/*/pixQrCode' => Http::response(['errors' => [['code' => 'qr_error']]], 500),
            '*/payments/pay_1' => Http::response(['id' => 'pay_1', 'status' => 'DELETED'], 200),
            '*/payments' => Http::response(['id' => 'pay_1', 'status' => 'PENDING'], 200),
        ]);
        $this->conta($this->tenant, 'KEY_A');
        $ag = $this->agendamentoComServico($this->tenant, '100.00');

        $payment = PaymentManager::for($this->tenant)->createPixPayment($ag);

        $this->assertSame(PaymentStatus::Failed, $payment->status);
        $this->assertSame('pay_1', $payment->provider_payment_id);
        $this->assertSame('cancelado', $ag->fresh()->status);
        Http::assertSent(fn ($req) => $req->method() === 'DELETE' && str_ends_with($req->url(), '/payments/pay_1'));
    }

    public function test_credenciais_nao_sao_serializadas(): void
    {
        $conta = $this->conta($this->tenant, 'SECRET_KEY');

        $this->assertArrayNotHasKey('access_token', $conta->toArray());
        $this->assertStringNotContainsString('SECRET_KEY', $conta->toJson());

        // Cifrado em repouso, mas utilizável pela aplicação.
        $raw = DB::table('payment_accounts')->where('id', $conta->id)->value('access_token');
        $this->assertNotSame('SECRET_KEY', $raw);
        $this->assertSame('SECRET_KEY', $conta->fresh()->access_token);
    }

    public function test_sem_conta_configurada_falha_explicitamente(): void
    {
        $ag = $this->agendamentoComServico($this->tenant, '100.00');

        $this->expectException(\App\Support\Payments\PaymentNotConfiguredException::class);

        PaymentManager::for($this->tenant)->createPixPayment($ag);
    }
}
