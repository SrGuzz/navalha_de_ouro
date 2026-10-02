<?php

namespace Tests\Feature;

use App\Models\PaymentAccount;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Pagamento online só vale se o plano SaaS da barbearia incluir o recurso. */
class PagamentoOnlinePlanoTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->atuarComoDono();
        PaymentAccount::create([
            'provider' => 'asaas', 'access_token' => 'KEY', 'status' => 'active',
            'pix_enabled' => true, 'credit_card_enabled' => true,
        ]);
    }

    private function ligar()
    {
        return $this->patchJson('/api/configuracoes/pagamento', ['onlinePaymentEnabled' => true]);
    }

    public function test_plano_sem_pagamento_online_nao_deixa_ligar(): void
    {
        $this->planoSaas(['allow_online_payments' => false]);

        $this->ligar()->assertStatus(422)->assertJsonValidationErrorFor('onlinePaymentEnabled');
        $this->assertStringContainsString('plano', $this->ligar()->json('errors.onlinePaymentEnabled.0'));
        $this->assertDatabaseHas('tenants', ['id' => $this->tenant->id, 'online_payment_enabled' => false]);
        $this->getJson('/api/configuracoes/pagamento')->assertJsonPath('onlinePaymentAllowedByPlan', false);
    }

    public function test_barbearia_sem_plano_nao_tem_pagamento_online(): void
    {
        $this->ligar()->assertStatus(422)->assertJsonValidationErrorFor('onlinePaymentEnabled');
        $this->getJson('/api/configuracoes/pagamento')->assertJsonPath('onlinePaymentAllowedByPlan', false);
    }

    public function test_plano_que_inclui_libera_e_rebaixar_desliga_a_cobranca(): void
    {
        $plano = $this->planoSaas();

        $this->ligar()->assertOk()->assertJsonPath('onlinePaymentEnabled', true)->assertJsonPath('onlinePaymentAllowedByPlan', true);
        $this->getJson('/api/pagamentos/metodos')->assertJson(['pix' => true, 'cartao' => true]);

        // Rebaixou para um plano sem o recurso: a cobrança online para sozinha.
        $plano->update(['allow_online_payments' => false]);

        $this->getJson('/api/pagamentos/metodos')->assertJson(['pix' => false, 'cartao' => false]);
        $this->assertFalse($this->tenant->fresh()->pagamentoOnlineAtivo());
        $this->assertFalse($this->tenant->fresh()->paymentPolicy()->onlinePaymentEnabled);
    }
}
