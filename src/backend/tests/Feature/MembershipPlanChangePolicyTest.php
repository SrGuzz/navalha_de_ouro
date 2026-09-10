<?php

namespace Tests\Feature;

use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\CustomerCard;
use App\Models\PaymentAccount;
use App\Models\Plano;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class MembershipPlanChangePolicyTest extends TestCase
{
    use RefreshDatabase;

    private Plano $plan;
    private Assinatura $subscription;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('payments.asaas.environment', 'sandbox');

        $account = PaymentAccount::create([
            'provider' => 'asaas',
            'access_token' => 'sandbox-key',
            'status' => 'active',
            'credit_card_enabled' => true,
        ]);
        $client = Cliente::factory()->create();
        $card = CustomerCard::create([
            'cliente_id' => $client->id,
            'payment_account_id' => $account->id,
            'provider' => 'asaas',
            'provider_token' => 'token-test',
            'brand' => 'Visa',
            'last_four' => '1111',
            'expiry_month' => 12,
            'expiry_year' => 2030,
            'holder_name' => $client->nome,
            'is_default' => true,
        ]);
        $this->plan = Plano::create([
            'nome' => 'Clube Ouro',
            'preco_mensal' => 50,
            'ciclo' => 'mensal',
        ]);
        $this->subscription = Assinatura::create([
            'cliente_id' => $client->id,
            'cliente_nome' => $client->nome,
            'plano_id' => $this->plan->id,
            'plano_nome' => $this->plan->nome,
            'contracted_price' => 50,
            'billing_cycle' => 'mensal',
            'status' => 'ativo',
            'provider' => 'asaas',
            'provider_subscription_id' => 'sub_customer_1',
            'customer_card_id' => $card->id,
        ]);

        $this->atuarComoDono();
    }

    public function test_politica_preservar_altera_catalogo_mas_mantem_contrato_existente(): void
    {
        Http::fake();

        $this->patchJson("/api/planos/{$this->plan->id}", [
            'precoMensal' => 65,
            'ciclo' => 'trimestral',
        ])->assertOk();

        $this->assertSame(65.0, $this->plan->fresh()->preco_mensal);
        $this->assertSame('50.00', $this->subscription->fresh()->contracted_price);
        $this->assertSame('mensal', $this->subscription->fresh()->billing_cycle);
        Http::assertNothingSent();
    }

    public function test_politica_atualizar_sincroniza_asaas_e_contrato_local_no_proximo_ciclo(): void
    {
        $this->tenant->update(['membership_plan_change_policy' => 'update_existing']);
        Http::fake(['*/subscriptions/sub_customer_1' => Http::response(['id' => 'sub_customer_1', 'status' => 'ACTIVE'], 200)]);

        $this->patchJson("/api/planos/{$this->plan->id}", [
            'precoMensal' => 75,
            'ciclo' => 'trimestral',
        ])->assertOk();

        $fresh = $this->subscription->fresh();
        $this->assertSame('75.00', $fresh->contracted_price);
        $this->assertSame('trimestral', $fresh->billing_cycle);
        Http::assertSent(fn (Request $request) =>
            $request->method() === 'POST'
            && str_ends_with($request->url(), '/subscriptions/sub_customer_1')
            && $request['value'] === 75.0
            && $request['cycle'] === 'QUARTERLY'
            && $request['updatePendingPayments'] === false
        );
    }

    public function test_falha_no_asaas_impede_alteracao_local(): void
    {
        $this->tenant->update(['membership_plan_change_policy' => 'update_existing']);
        Http::fake(['*/subscriptions/sub_customer_1' => Http::response([
            'errors' => [['description' => 'Assinatura bloqueada.']],
        ], 422)]);

        $this->patchJson("/api/planos/{$this->plan->id}", ['precoMensal' => 90])
            ->assertUnprocessable()
            ->assertJsonPath('errors.precoMensal.0', 'O plano não foi alterado porque uma assinatura não pôde ser atualizada no Asaas: Assinatura bloqueada.');

        $this->assertSame(50.0, $this->plan->fresh()->preco_mensal);
        $this->assertSame('50.00', $this->subscription->fresh()->contracted_price);
    }

    public function test_dono_define_politica_no_painel_de_configuracoes(): void
    {
        $this->patchJson('/api/configuracoes/pagamento', [
            'membershipPlanChangePolicy' => 'update_existing',
        ])->assertOk()->assertJsonPath('membershipPlanChangePolicy', 'update_existing');

        $this->assertSame('update_existing', $this->tenant->fresh()->membership_plan_change_policy);
    }
}
