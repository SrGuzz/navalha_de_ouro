<?php

namespace Tests\Feature;

use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\PaymentAccount;
use App\Models\Plano;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Vender planos de assinatura pelo app é recurso do plano da plataforma
 * (pagamento online). Sem ele, novos clientes não assinam; quem já assina
 * continua.
 */
class VendaPlanosRecursoTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    private Plano $plano;

    protected function setUp(): void
    {
        parent::setUp();
        Http::fake();
        PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'KEY', 'status' => 'active', 'credit_card_enabled' => true]);
        $this->cliente = Cliente::factory()->create(['cpf' => '52998224725']);
        $this->plano = Plano::create(['nome' => 'Plano Ouro', 'preco_mensal' => '89.90', 'ciclo' => 'mensal']);
        Sanctum::actingAs($this->cliente);
    }

    public function test_plano_da_plataforma_sem_pagamento_online_nao_vende_planos_para_novos_clientes(): void
    {
        $this->planoSaas(['allow_online_payments' => false]);

        $this->getJson('/api/barbearia')->assertOk()->assertJsonPath('regras.vendePlanos', false);
        $this->postJson('/api/assinantes', ['planoId' => $this->plano->id, 'cardId' => null])
            ->assertStatus(422)
            ->assertJsonPath('errors.planoId.0', 'Esta barbearia não está vendendo planos pelo app no momento.');
        Http::assertNothingSent();
    }

    public function test_quem_ja_assina_nao_e_barrado_pela_trava(): void
    {
        $this->planoSaas(['allow_online_payments' => false]);
        Assinatura::create([
            'cliente_id' => $this->cliente->id, 'plano_id' => $this->plano->id, 'status' => 'ativo',
            'payment_account_id' => PaymentAccount::first()->id,
        ]);

        $resp = $this->postJson('/api/assinantes', ['planoId' => $this->plano->id, 'cardId' => null]);
        $this->assertNotSame('Esta barbearia não está vendendo planos pelo app no momento.', $resp->json('errors.planoId.0'));
    }

    public function test_dono_ve_por_que_os_planos_nao_aparecem(): void
    {
        $this->atuarComoDono();
        $motivo = fn () => $this->getJson('/api/configuracoes/pagamento')->assertOk()->json('planSales');

        $this->planoSaas(['allow_online_payments' => false]);
        $this->assertSame(['open' => false, 'reason' => 'plan'], $motivo());

        $this->planoSaas();
        PaymentAccount::first()->update(['credit_card_enabled' => false]);
        $this->assertSame(['open' => false, 'reason' => 'no_card'], $motivo());

        PaymentAccount::first()->update(['status' => 'inactive']);
        $this->assertSame(['open' => false, 'reason' => 'no_account'], $motivo());

        PaymentAccount::first()->update(['status' => 'active', 'credit_card_enabled' => true]);
        $this->assertSame(['open' => true, 'reason' => null], $motivo());
    }

    public function test_com_pagamento_online_no_plano_e_cartao_na_conta_vende(): void
    {
        $this->planoSaas();
        $this->getJson('/api/barbearia')->assertOk()->assertJsonPath('regras.vendePlanos', true);

        PaymentAccount::first()->update(['credit_card_enabled' => false]);
        $this->getJson('/api/barbearia')->assertOk()->assertJsonPath('regras.vendePlanos', false);
    }
}
