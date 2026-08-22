<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\CustomerPaymentProfile;
use App\Models\PaymentAccount;
use App\Models\Servico;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Payments\PaymentManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Fase E.1 — o customer do provider é PERSISTIDO (CustomerPaymentProfile) e
 * reutilizado, em vez de recriado a cada cobrança. Multi-provider e isolado por tenant.
 */
class PaymentCustomerProfileTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('payments.asaas.environment', 'sandbox');
    }

    private function fakeAsaas(): void
    {
        $pay = 0;
        Http::fake([
            '*/customers' => Http::response(['id' => 'cus_1'], 200),
            '*/payments/*/pixQrCode' => Http::response(['payload' => 'PIX', 'encodedImage' => 'QR', 'expirationDate' => '2030-01-01 00:00:00'], 200),
            '*/payments' => function () use (&$pay) {
                return Http::response(['id' => 'pay_'.(++$pay), 'status' => 'PENDING'], 200);
            },
        ]);
    }

    private function conta(Tenant $tenant): PaymentAccount
    {
        return app(CurrentTenant::class)->run($tenant, fn () => PaymentAccount::create([
            'provider' => 'asaas', 'access_token' => 'KEY', 'status' => 'active',
        ]));
    }

    private function agendamento(Tenant $tenant, Cliente $cliente): Agendamento
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($cliente) {
            $servico = Servico::create(['nome' => 'Corte', 'duracao_min' => 30, 'preco' => '100.00', 'comissao_pct' => 50]);

            return Agendamento::factory()->create([
                'cliente_id' => $cliente->id, 'servico_id' => $servico->id, 'servico_nome' => 'Corte', 'status' => 'agendado',
            ]);
        });
    }

    private function cliente(Tenant $tenant): Cliente
    {
        return app(CurrentTenant::class)->run($tenant, fn () => Cliente::factory()->create(['telefone' => '11999990000']));
    }

    private function contarCustomers(): int
    {
        return Http::recorded(fn ($request) => str_ends_with($request->url(), '/customers'))->count();
    }

    public function test_primeira_cobranca_cria_customer_no_provider(): void
    {
        $this->fakeAsaas();
        $this->conta($this->tenant);
        $cliente = $this->cliente($this->tenant);

        PaymentManager::for($this->tenant)->createPixPayment($this->agendamento($this->tenant, $cliente));

        $this->assertSame(1, $this->contarCustomers());
        $profile = app(CurrentTenant::class)->run($this->tenant, fn () => CustomerPaymentProfile::where('cliente_id', $cliente->id)->first());
        $this->assertNotNull($profile);
        $this->assertSame('cus_1', $profile->provider_customer_id);
    }

    public function test_segunda_cobranca_reutiliza_provider_customer(): void
    {
        $this->fakeAsaas();
        $this->conta($this->tenant);
        $cliente = $this->cliente($this->tenant);

        PaymentManager::for($this->tenant)->createPixPayment($this->agendamento($this->tenant, $cliente));
        PaymentManager::for($this->tenant)->createPixPayment($this->agendamento($this->tenant, $cliente));

        // Customer criado só uma vez; profile único.
        $this->assertSame(1, $this->contarCustomers());
        $total = app(CurrentTenant::class)->run($this->tenant, fn () => CustomerPaymentProfile::where('cliente_id', $cliente->id)->count());
        $this->assertSame(1, $total);
    }

    public function test_tenant_a_nunca_reutiliza_profile_de_b(): void
    {
        $this->fakeAsaas();
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        $contaB = $this->conta($tenantB);
        $clienteB = $this->cliente($tenantB);
        // Profile pré-existente em B.
        app(CurrentTenant::class)->run($tenantB, fn () => CustomerPaymentProfile::create([
            'cliente_id' => $clienteB->id, 'payment_account_id' => $contaB->id, 'provider' => 'asaas', 'provider_customer_id' => 'cus_B',
        ]));

        // A cobra para o próprio cliente: cria o SEU customer, não enxerga o de B.
        $this->conta($this->tenant);
        $clienteA = $this->cliente($this->tenant);
        PaymentManager::for($this->tenant)->createPixPayment($this->agendamento($this->tenant, $clienteA));

        $profileA = app(CurrentTenant::class)->run($this->tenant, fn () => CustomerPaymentProfile::where('cliente_id', $clienteA->id)->first());
        $this->assertSame('cus_1', $profileA->provider_customer_id);
        // O profile de B permanece intacto e não é acessível de A (escopo).
        $this->assertNull(app(CurrentTenant::class)->run($this->tenant, fn () => CustomerPaymentProfile::where('provider_customer_id', 'cus_B')->first()));
    }

    public function test_providers_diferentes_tem_ids_diferentes_para_o_mesmo_cliente(): void
    {
        $cliente = $this->cliente($this->tenant);

        app(CurrentTenant::class)->run($this->tenant, function () use ($cliente) {
            $contaAsaas = PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'K1', 'status' => 'active']);
            $contaMp = PaymentAccount::create(['provider' => 'mercadopago', 'access_token' => 'K2', 'status' => 'active']);

            CustomerPaymentProfile::create(['cliente_id' => $cliente->id, 'payment_account_id' => $contaAsaas->id, 'provider' => 'asaas', 'provider_customer_id' => 'cus_asaas']);
            CustomerPaymentProfile::create(['cliente_id' => $cliente->id, 'payment_account_id' => $contaMp->id, 'provider' => 'mercadopago', 'provider_customer_id' => 'cus_mp']);
        });

        $total = app(CurrentTenant::class)->run($this->tenant, fn () => CustomerPaymentProfile::where('cliente_id', $cliente->id)->count());
        $this->assertSame(2, $total); // um por provider, sem conflito
    }

    public function test_chamadas_simultaneas_nao_criam_profiles_duplicados(): void
    {
        $conta = $this->conta($this->tenant);
        $cliente = $this->cliente($this->tenant);

        app(CurrentTenant::class)->run($this->tenant, function () use ($conta, $cliente) {
            CustomerPaymentProfile::create(['cliente_id' => $cliente->id, 'payment_account_id' => $conta->id, 'provider' => 'asaas', 'provider_customer_id' => 'cus_1']);

            // O mesmo vínculo lógico não pode ser criado de novo (UNIQUE).
            $this->expectException(\Illuminate\Database\QueryException::class);
            CustomerPaymentProfile::create(['cliente_id' => $cliente->id, 'payment_account_id' => $conta->id, 'provider' => 'asaas', 'provider_customer_id' => 'cus_2']);
        });
    }
}
